import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleOAuthCallback, handleOAuthStart } from '../../functions/_lib/oauth';
import type { CfEnv, D1Database, D1PreparedStatement, D1Result } from '../../functions/_lib/types';
import { onRequestGet as githubStartGet } from '../../functions/api/auth/github';
import { onRequestGet as githubCallbackGet } from '../../functions/api/auth/github/callback';
import { onRequestGet as googleStartGet } from '../../functions/api/auth/google';
import { onRequestGet as googleCallbackGet } from '../../functions/api/auth/google/callback';
import { onRequestPost as logoutPost } from '../../functions/api/auth/logout';
import { onRequestGet as authMeGet } from '../../functions/api/auth/me';
import { onRequestPost as tokenPost } from '../../functions/api/auth/token';
import { onRequestGet as syncGet, onRequestPost as syncPost } from '../../functions/api/sync';

/**
 * Minimal Cloudflare D1 adapter backed by Node's built-in SQLite (`node:sqlite`),
 * initialized from `migrations/0001_init.sql` so integration tests run real SQL queries.
 */
function createSqliteD1(): D1Database & { raw: DatabaseSync } {
	const db = new DatabaseSync(':memory:');
	const migrationSql = readFileSync(resolve(process.cwd(), 'migrations/0001_init.sql'), 'utf8');
	db.exec(migrationSql);

	class Statement implements D1PreparedStatement {
		constructor(public readonly sql: string, private params: unknown[] = []) {}

		bind(...args: unknown[]): D1PreparedStatement {
			return new Statement(this.sql, args);
		}

		async first<T = Record<string, unknown>>() {
			const stmt = db.prepare(this.sql);
			const row = stmt.get(...(this.params as never[])) as T | undefined;
			return row ?? null;
		}

		async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
			const stmt = db.prepare(this.sql);
			const results = stmt.all(...(this.params as never[])) as T[];
			return { results, success: true };
		}

		async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
			const stmt = db.prepare(this.sql);
			const info = stmt.run(...(this.params as never[]));
			return { success: true, meta: { changes: info.changes } };
		}
	}

	return {
		raw: db,
		prepare(sql: string) {
			return new Statement(sql);
		},
		async batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
			db.exec('BEGIN');
			try {
				const out: D1Result<T>[] = [];
				for (const s of statements) {
					const sql = (s as Statement).sql;
					if (/^\s*select\b/i.test(sql) || /\breturning\b/i.test(sql)) {
						out.push(await s.all<T>());
					} else {
						out.push(await s.run<T>());
					}
				}
				db.exec('COMMIT');
				return out;
			} catch (err) {
				db.exec('ROLLBACK');
				throw err;
			}
		}
	};
}

function extractSetCookies(headers: Headers): string[] {
	const maybeGetSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
	if (typeof maybeGetSetCookie === 'function') {
		return maybeGetSetCookie.call(headers);
	}
	const single = headers.get('Set-Cookie');
	return single ? [single] : [];
}

function cookiePairFromSetCookie(setCookie: string): string {
	return setCookie.split(';')[0];
}

describe('Cloudflare Pages Functions Integration (D1 + oauth4webapi + jose)', () => {
	let d1: ReturnType<typeof createSqliteD1>;
	let env: CfEnv;

	beforeEach(() => {
		d1 = createSqliteD1();
		env = {
			DB: d1,
			SESSION_SECRET: 'integration-test-session-secret-32chars',
			GOOGLE_CLIENT_ID: 'google-client-123.apps.googleusercontent.com',
			GOOGLE_CLIENT_SECRET: 'google-secret-xyz',
			GITHUB_CLIENT_ID: 'github-client-123',
			GITHUB_CLIENT_SECRET: 'github-secret-xyz'
		};
	});

	afterEach(() => {
		d1.raw.close();
	});

	it('reports configured providers and unauthenticated state on GET /api/auth/me', async () => {
		const res = await authMeGet({
			request: new Request('https://prepin.pawel.in/api/auth/me'),
			env
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			authenticated: false,
			user: null,
			syncSeq: 0,
			providers: { google: true, github: true }
		});
	});

	it('completes full Google OAuth PKCE + OIDC ID token flow via oauth4webapi and creates D1 user + session', async () => {
		// 1. Start OAuth via route handler
		const startRes = await googleStartGet({
			request: new Request(
				'https://prepin.pawel.in/api/auth/google?returnTo=%2Finterview-questions%23dp'
			),
			env
		});
		expect(startRes.status).toBe(302);
		const authLocation = new URL(startRes.headers.get('Location')!);
		expect(authLocation.origin + authLocation.pathname).toBe(
			'https://accounts.google.com/o/oauth2/v2/auth'
		);
		expect(authLocation.searchParams.get('scope')).toBe('openid email profile');
		expect(authLocation.searchParams.get('code_challenge_method')).toBe('S256');
		const state = authLocation.searchParams.get('state')!;
		const nonce = authLocation.searchParams.get('nonce')!;
		const stateCookie = cookiePairFromSetCookie(extractSetCookies(startRes.headers)[0]);
		expect(stateCookie).toContain('os_oauth_state=');

		// 2. Mint a real RS256 Google ID Token + JWKS for oauth4webapi verification
		const { publicKey, privateKey } = await generateKeyPair('RS256');
		const jwk = await exportJWK(publicKey);
		jwk.kid = 'google-test-kid-1';
		jwk.alg = 'RS256';
		jwk.use = 'sig';

		const idToken = await new SignJWT({
			email: 'pawel@example.com',
			email_verified: true,
			name: 'Pawel Borkar',
			picture: 'https://lh3.googleusercontent.com/a/avatar.png',
			nonce
		})
			.setProtectedHeader({ alg: 'RS256', kid: 'google-test-kid-1' })
			.setIssuer('https://accounts.google.com')
			.setAudience(env.GOOGLE_CLIENT_ID as string)
			.setSubject('google-sub-999')
			.setIssuedAt()
			.setExpirationTime('5m')
			.sign(privateKey);

		const mockFetch: typeof fetch = async (input, init) => {
			const url = String(input);
			if (url === 'https://oauth2.googleapis.com/token') {
				const form = new URLSearchParams(String(init?.body ?? ''));
				expect(form.get('code')).toBe('google-auth-code-1');
				expect(form.get('client_secret')).toBe('google-secret-xyz');
				expect(form.get('code_verifier')).toBeTruthy();
				return new Response(
					JSON.stringify({
						access_token: 'google-access-token',
						token_type: 'Bearer',
						expires_in: 3600,
						id_token: idToken
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				);
			}
			if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
				return new Response(JSON.stringify({ keys: [jwk] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		};

		// 3. Callback
		const cbUrl = `https://prepin.pawel.in/api/auth/google/callback?code=google-auth-code-1&state=${encodeURIComponent(state)}`;
		const cbRes = await handleOAuthCallback(
			'google',
			{
				request: new Request(cbUrl, { headers: { Cookie: stateCookie } }),
				env
			},
			{ fetchImpl: mockFetch }
		);

		expect(cbRes.status).toBe(302);
		expect(cbRes.headers.get('Location')).toBe('/interview-questions?auth_ok=google#dp');

		const cookies = extractSetCookies(cbRes.headers);
		const sessionCookieHeader = cookies.find((c) => c.startsWith('os_session='));
		expect(sessionCookieHeader).toBeTruthy();
		expect(sessionCookieHeader).toContain('HttpOnly');
		expect(sessionCookieHeader).toContain('Secure');

		// 4. Verify /api/auth/me reads the session cookie and D1 user row
		const sessionCookiePair = cookiePairFromSetCookie(sessionCookieHeader!);
		const meRes = await authMeGet({
			request: new Request('https://prepin.pawel.in/api/auth/me', {
				headers: { Cookie: sessionCookiePair }
			}),
			env
		});
		expect(await meRes.json()).toEqual({
			authenticated: true,
			user: {
				id: 'google:google-sub-999',
				provider: 'google',
				login: 'pawel@example.com',
				name: 'Pawel Borkar',
				avatar_url: 'https://lh3.googleusercontent.com/a/avatar.png'
			},
			syncSeq: 0,
			providers: { google: true, github: true }
		});
	});

	it('completes full GitHub OAuth flow via oauth4webapi and rejects state mismatch', async () => {
		const startRes = await githubStartGet({
			request: new Request('https://prepin.pawel.in/api/auth/github?returnTo=%2Fauth.html'),
			env
		});
		expect(startRes.status).toBe(302);
		const authLocation = new URL(startRes.headers.get('Location')!);
		expect(authLocation.origin + authLocation.pathname).toBe(
			'https://github.com/login/oauth/authorize'
		);
		expect(authLocation.searchParams.get('scope')).toBe('read:user user:email');
		const state = authLocation.searchParams.get('state')!;
		const stateCookie = cookiePairFromSetCookie(extractSetCookies(startRes.headers)[0]);

		// CSRF mismatch must fail cleanly and redirect with auth_error
		const badCb = await githubCallbackGet({
			request: new Request(
				'https://prepin.pawel.in/api/auth/github/callback?code=c1&state=wrong-state',
				{ headers: { Cookie: stateCookie } }
			),
			env
		});
		expect(badCb.status).toBe(302);
		expect(badCb.headers.get('Location')).toContain('/auth.html?auth_error=');

		// Also verify google/callback route wrapper rejects invalid state cleanly
		const badGoogleCb = await googleCallbackGet({
			request: new Request('https://prepin.pawel.in/api/auth/google/callback?code=c1&state=bad'),
			env
		});
		expect(badGoogleCb.status).toBe(302);
		expect(badGoogleCb.headers.get('Location')).toContain('/?auth_error=');

		// Valid callback
		const mockFetch: typeof fetch = async (input) => {
			const url = String(input);
			if (url === 'https://github.com/login/oauth/access_token') {
				return new Response(
					JSON.stringify({
						access_token: 'gho_test_token',
						token_type: 'bearer',
						scope: 'read:user,user:email'
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				);
			}
			if (url === 'https://api.github.com/user') {
				return new Response(
					JSON.stringify({
						id: 4242,
						login: 'pawelborkar',
						name: 'Pawel',
						avatar_url: 'https://avatars.githubusercontent.com/u/4242'
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				);
			}
			throw new Error(`Unexpected URL: ${url}`);
		};

		const okCb = await handleOAuthCallback(
			'github',
			{
				request: new Request(
					`https://prepin.pawel.in/api/auth/github/callback?code=gh_code&state=${encodeURIComponent(state)}`,
					{ headers: { Cookie: stateCookie } }
				),
				env
			},
			{ fetchImpl: mockFetch }
		);
		expect(okCb.status).toBe(302);
		expect(okCb.headers.get('Location')).toBe('/auth.html?auth_ok=github');

		const sessionCookiePair = cookiePairFromSetCookie(
			extractSetCookies(okCb.headers).find((c) => c.startsWith('os_session='))!
		);
		const meRes = await authMeGet({
			request: new Request('https://prepin.pawel.in/api/auth/me', {
				headers: { Cookie: sessionCookiePair }
			}),
			env
		});
		const meJson = await meRes.json();
		expect(meJson.authenticated).toBe(true);
		expect(meJson.user).toEqual({
			id: 'github:4242',
			provider: 'github',
			login: 'pawelborkar',
			name: 'Pawel',
			avatar_url: 'https://avatars.githubusercontent.com/u/4242'
		});
	});

	it('syncs notes, FSRS cards, revlogs, kv checklists, LWW conflicts, and tombstones across devices in D1', async () => {
		// Unauthenticated sync must be 401
		const unauthSync = await syncGet({
			request: new Request('https://prepin.pawel.in/api/sync?since=0'),
			env
		});
		expect(unauthSync.status).toBe(401);

		// Authenticate via PAT token endpoint (mocking global fetch briefly for /user)
		const origFetch = globalThis.fetch;
		globalThis.fetch = async () =>
			new Response(
				JSON.stringify({ id: 777, login: 'devuser', name: 'Dev User', avatar_url: '' }),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			);
		let sessionCookie = '';
		try {
			const tokRes = await tokenPost({
				request: new Request('https://prepin.pawel.in/api/auth/token', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ token: 'ghp_valid' })
				}),
				env
			});
			expect(tokRes.status).toBe(200);
			sessionCookie = cookiePairFromSetCookie(extractSetCookies(tokRes.headers)[0]);
		} finally {
			globalThis.fetch = origFetch;
		}

		// Device A pushes note, card, revlog, and checklist kv
		const push1 = await syncPost({
			request: new Request('https://prepin.pawel.in/api/sync', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
				body: JSON.stringify({
					mode: 'merge',
					since: 0,
					notes: [
						{
							key: 'item:lp-gil',
							updatedAt: 2000,
							deletedAt: null,
							record: {
								key: 'item:lp-gil',
								scope: 'item',
								page: 'interview-questions',
								markdown: 'GIL note v1',
								tags: [],
								createdAt: 1000,
								updatedAt: 2000
							}
						}
					],
					cards: [],
					revlogs: [
						{
							revKey: 'lp-gil:2000',
							reviewAt: 2000,
							record: { key: 'lp-gil', rating: 3, state: 1, due: '2026-12-05T00:00:00Z', stability: 1, difficulty: 5, scheduled_days: 1, reviewAt: 2000 }
						}
					],
					kv: [
						{
							key: 'cr-roadmap-checks-v1',
							value: { 'lc:two-sum': true },
							updatedAt: 2000
						}
					]
				})
			}),
			env
		});
		expect(push1.status).toBe(200);
		const p1Body = await push1.json();
		expect(p1Body.serverSeq).toBe(1);

		// Device B pulls since=0
		const pullB1 = await syncGet({
			request: new Request('https://prepin.pawel.in/api/sync?since=0', {
				headers: { Cookie: sessionCookie }
			}),
			env
		});
		const b1Body = await pullB1.json();
		expect(b1Body.serverSeq).toBe(1);
		expect(b1Body.notes).toHaveLength(1);
		expect(b1Body.notes[0].record.markdown).toBe('GIL note v1');
		expect(b1Body.revlogs).toHaveLength(1);
		expect(b1Body.kv[0].value).toEqual({ 'lc:two-sum': true });

		// Stale update (updatedAt: 1500 < 2000) must NOT overwrite newer server note
		await syncPost({
			request: new Request('https://prepin.pawel.in/api/sync', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
				body: JSON.stringify({
					mode: 'merge',
					since: 1,
					notes: [
						{
							key: 'item:lp-gil',
							updatedAt: 1500,
							deletedAt: null,
							record: {
								key: 'item:lp-gil',
								scope: 'item',
								page: 'interview-questions',
								markdown: 'Stale note should lose',
								tags: [],
								createdAt: 1000,
								updatedAt: 1500
							}
						}
					]
				})
			}),
			env
		});

		const checkAfterStale = await syncGet({
			request: new Request('https://prepin.pawel.in/api/sync?since=0', {
				headers: { Cookie: sessionCookie }
			}),
			env
		});
		const afterStaleBody = await checkAfterStale.json();
		expect(afterStaleBody.notes[0].record.markdown).toBe('GIL note v1');

		// Device A deletes note (tombstone updatedAt: 3000)
		const delRes = await syncPost({
			request: new Request('https://prepin.pawel.in/api/sync', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
				body: JSON.stringify({
					mode: 'merge',
					since: 2,
					notes: [{ key: 'item:lp-gil', updatedAt: 3000, deletedAt: 3000, record: null }]
				})
			}),
			env
		});
		const delBody = await delRes.json();
		expect(delBody.serverSeq).toBe(3);

		// Device B pulls delta since=1 -> receives tombstone
		const pullB2 = await syncGet({
			request: new Request('https://prepin.pawel.in/api/sync?since=1', {
				headers: { Cookie: sessionCookie }
			}),
			env
		});
		const b2Body = await pullB2.json();
		expect(b2Body.notes).toHaveLength(1);
		expect(b2Body.notes[0].deletedAt).toBe(3000);
		expect(b2Body.notes[0].record).toBeNull();

		// Logout clears cookie
		const outRes = await logoutPost({
			request: new Request('https://prepin.pawel.in/api/auth/logout', { method: 'POST' })
		});
		expect(outRes.status).toBe(200);
		expect(extractSetCookies(outRes.headers)[0]).toContain('Max-Age=0');
	});
});
