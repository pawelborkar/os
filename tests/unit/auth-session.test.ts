import { describe, expect, it } from 'vitest';
import {
	buildOAuthStateCookie,
	buildSessionCookie,
	clearOAuthStateCookie,
	clearSessionCookie,
	getConfiguredProviders,
	getSessionSecret,
	providerFromUserId,
	readCookie,
	sanitizeReturnTo,
	signOAuthStateToken,
	signSessionToken,
	verifyOAuthStateToken,
	verifySessionToken
} from '../../functions/_lib/session';

describe('Session & OAuth State Security Helpers (jose)', () => {
	const secret = 'test-super-secret-key-at-least-32-chars';

	it('signs and verifies HttpOnly session JWTs and rejects tampered/wrong-secret tokens', async () => {
		const token = await signSessionToken(
			{ uid: 'google:109876', login: 'pawel@example.com', provider: 'google' },
			secret
		);
		expect(token.split('.')).toHaveLength(3);

		const verified = await verifySessionToken(`foo=bar; os_session=${token}; baz=1`, secret);
		expect(verified).toMatchObject({
			uid: 'google:109876',
			login: 'pawel@example.com',
			provider: 'google'
		});

		// Tamper with payload segment
		const [hdr, payload, sig] = token.split('.');
		const tampered = `${hdr}.${payload.slice(0, -2)}AA.${sig}`;
		expect(await verifySessionToken(`os_session=${tampered}`, secret)).toBeNull();

		// Wrong secret
		expect(await verifySessionToken(`os_session=${token}`, 'different-secret')).toBeNull();

		// Missing cookie
		expect(await verifySessionToken('other=abc', secret)).toBeNull();
	});

	it('signs and verifies OAuth PKCE/state/nonce tokens', async () => {
		const token = await signOAuthStateToken(
			{
				provider: 'google',
				state: 'state-xyz',
				codeVerifier: 'verifier-abc',
				nonce: 'nonce-123',
				returnTo: '/interview-questions.html#dp'
			},
			secret
		);

		const verified = await verifyOAuthStateToken(`os_oauth_state=${token}`, secret);
		expect(verified).toEqual({
			provider: 'google',
			state: 'state-xyz',
			codeVerifier: 'verifier-abc',
			nonce: 'nonce-123',
			returnTo: '/interview-questions.html#dp'
		});

		expect(await verifyOAuthStateToken(`os_oauth_state=${token}`, 'wrong-secret')).toBeNull();
	});

	it('sanitizes returnTo paths against open redirects', () => {
		expect(sanitizeReturnTo('/interview-questions.html?tab=py#dp')).toBe(
			'/interview-questions.html?tab=py#dp'
		);
		expect(sanitizeReturnTo('https://evil.example/phish')).toBe('/');
		expect(sanitizeReturnTo('//evil.example/phish')).toBe('/');
		expect(sanitizeReturnTo('/\\evil.example')).toBe('/');
		expect(sanitizeReturnTo('/bad\r\nheader')).toBe('/');
		expect(sanitizeReturnTo(null)).toBe('/');
	});

	it('builds Secure cookies on HTTPS and omits Secure on HTTP localhost', () => {
		const httpsReq = new Request('https://prepin.pawel.in/api/auth/me');
		const httpReq = new Request('http://localhost:8788/api/auth/me');

		const httpsCookie = buildSessionCookie('tok', httpsReq);
		expect(httpsCookie).toContain('os_session=tok');
		expect(httpsCookie).toContain('HttpOnly');
		expect(httpsCookie).toContain('SameSite=Lax');
		expect(httpsCookie).toContain('Secure');

		const httpCookie = buildSessionCookie('tok', httpReq);
		expect(httpCookie).not.toContain('Secure');
		expect(clearSessionCookie(httpsReq)).toContain('Max-Age=0');

		const stateCookie = buildOAuthStateCookie('st', httpsReq);
		expect(stateCookie).toContain('Path=/api/auth');
		expect(stateCookie).toContain('Max-Age=600');
		expect(clearOAuthStateCookie(httpsReq)).toContain('Max-Age=0');
	});

	it('detects configured providers and extracts cookies/provider ids', () => {
		expect(
			getConfiguredProviders({
				GOOGLE_CLIENT_ID: 'g-id',
				GOOGLE_CLIENT_SECRET: 'g-sec',
				VITE_GITHUB_CLIENT_ID: 'gh-id',
				GITHUB_CLIENT_SECRET: 'gh-sec'
			})
		).toEqual({ google: true, github: true });

		expect(getConfiguredProviders({ GOOGLE_CLIENT_ID: 'only-id' })).toEqual({
			google: false,
			github: false
		});

		expect(getSessionSecret({ SESSION_SECRET: 's1', GITHUB_CLIENT_SECRET: 's2' })).toBe('s1');
		expect(getSessionSecret({ GOOGLE_CLIENT_SECRET: 'g2' })).toBe('g2');
		expect(providerFromUserId('google:123')).toBe('google');
		expect(providerFromUserId('github:456')).toBe('github');
		expect(readCookie('a=1; os_session=abc.def.ghi; b=2', 'os_session')).toBe('abc.def.ghi');
	});
});
