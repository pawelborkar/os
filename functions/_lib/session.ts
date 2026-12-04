/**
 * Shared jose HS256 session & OAuth state cookie helpers for Cloudflare Pages Functions.
 */
import { SignJWT, jwtVerify } from 'jose';
import type {
	CfEnv,
	OAuthProvider,
	OAuthStatePayload,
	PublicUser,
	SessionPayload
} from './types';

export const SESSION_COOKIE_NAME = 'os_session';
export const OAUTH_STATE_COOKIE_NAME = 'os_oauth_state';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const OAUTH_STATE_TTL_SECONDS = 10 * 60; // 10 minutes
const enc = new TextEncoder();

export function jsonResponse(
	body: unknown,
	status = 200,
	extraHeaders: Record<string, string> = {}
): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			'Content-Type': 'application/json;charset=utf-8',
			'Cache-Control': 'no-store',
			...extraHeaders
		}
	});
}

export function getSessionSecret(env: CfEnv): string {
	return String(env?.SESSION_SECRET || env?.GITHUB_CLIENT_SECRET || env?.GOOGLE_CLIENT_SECRET || '');
}

export function getConfiguredProviders(env: CfEnv): { google: boolean; github: boolean } {
	return {
		google: Boolean(env?.GOOGLE_CLIENT_ID && env?.GOOGLE_CLIENT_SECRET),
		github: Boolean((env?.GITHUB_CLIENT_ID || env?.VITE_GITHUB_CLIENT_ID) && env?.GITHUB_CLIENT_SECRET)
	};
}

export function sanitizeReturnTo(raw: unknown): string {
	if (typeof raw !== 'string') return '/';
	const trimmed = raw.trim();
	if (
		!trimmed.startsWith('/') ||
		trimmed.startsWith('//') ||
		trimmed.includes('\\') ||
		/[\r\n\0]/.test(trimmed)
	) {
		return '/';
	}
	return trimmed;
}

async function importHmacKey(secret: string, purpose: 'session' | 'oauth-state' = 'session'): Promise<CryptoKey> {
	const keyMaterial = await crypto.subtle.digest(
		'SHA-256',
		enc.encode(`os-pawel-${purpose}-v2:${secret}`)
	);
	return crypto.subtle.importKey(
		'raw',
		keyMaterial,
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign', 'verify']
	);
}

export function readCookie(cookieHeader: string | null, name: string): string | null {
	if (!cookieHeader) return null;
	const parts = cookieHeader.split(';');
	for (const part of parts) {
		const eqIdx = part.indexOf('=');
		if (eqIdx === -1) continue;
		const key = part.slice(0, eqIdx).trim();
		if (key === name) {
			return part.slice(eqIdx + 1).trim();
		}
	}
	return null;
}

export async function signSessionToken(
	payload: Omit<SessionPayload, 'exp'>,
	secret: string
): Promise<string> {
	const key = await importHmacKey(secret, 'session');
	return new SignJWT({
		uid: payload.uid,
		login: payload.login,
		provider: payload.provider
	})
		.setProtectedHeader({ alg: 'HS256' })
		.setSubject(payload.uid)
		.setIssuedAt()
		.setExpirationTime(`${SESSION_TTL_SECONDS}s`)
		.sign(key);
}

export async function verifySessionToken(
	cookieHeader: string | null,
	secret: string
): Promise<SessionPayload | null> {
	const token = readCookie(cookieHeader, SESSION_COOKIE_NAME);
	if (!token || !secret) return null;

	try {
		const key = await importHmacKey(secret, 'session');
		const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
		if (typeof payload.uid !== 'string' || !payload.uid) return null;
		return {
			uid: payload.uid,
			login: typeof payload.login === 'string' ? payload.login : '',
			provider: payload.provider === 'google' ? 'google' : 'github',
			exp: typeof payload.exp === 'number' ? payload.exp * 1000 : Date.now()
		};
	} catch {
		return null;
	}
}

export async function signOAuthStateToken(
	payload: OAuthStatePayload,
	secret: string
): Promise<string> {
	const key = await importHmacKey(secret, 'oauth-state');
	return new SignJWT({
		provider: payload.provider,
		state: payload.state,
		codeVerifier: payload.codeVerifier,
		nonce: payload.nonce ?? null,
		returnTo: sanitizeReturnTo(payload.returnTo)
	})
		.setProtectedHeader({ alg: 'HS256' })
		.setIssuedAt()
		.setExpirationTime(`${OAUTH_STATE_TTL_SECONDS}s`)
		.sign(key);
}

export async function verifyOAuthStateToken(
	cookieHeader: string | null,
	secret: string
): Promise<OAuthStatePayload | null> {
	const token = readCookie(cookieHeader, OAUTH_STATE_COOKIE_NAME);
	if (!token || !secret) return null;

	try {
		const key = await importHmacKey(secret, 'oauth-state');
		const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
		if (
			(payload.provider !== 'google' && payload.provider !== 'github') ||
			typeof payload.state !== 'string' ||
			typeof payload.codeVerifier !== 'string'
		) {
			return null;
		}
		return {
			provider: payload.provider,
			state: payload.state,
			codeVerifier: payload.codeVerifier,
			nonce: typeof payload.nonce === 'string' ? payload.nonce : undefined,
			returnTo: sanitizeReturnTo(payload.returnTo)
		};
	} catch {
		return null;
	}
}

function buildCookieString(
	name: string,
	value: string,
	request: Request,
	{ path, maxAge }: { path: string; maxAge: number }
): string {
	const isHttps = new URL(request.url).protocol === 'https:';
	const parts = [
		`${name}=${value}`,
		'HttpOnly',
		`Path=${path}`,
		'SameSite=Lax',
		`Max-Age=${maxAge}`
	];
	if (isHttps) parts.push('Secure');
	return parts.join('; ');
}

export function buildSessionCookie(token: string, request: Request): string {
	return buildCookieString(SESSION_COOKIE_NAME, token, request, {
		path: '/',
		maxAge: SESSION_TTL_SECONDS
	});
}

export function clearSessionCookie(request: Request): string {
	return buildCookieString(SESSION_COOKIE_NAME, '', request, {
		path: '/',
		maxAge: 0
	});
}

export function buildOAuthStateCookie(token: string, request: Request): string {
	return buildCookieString(OAUTH_STATE_COOKIE_NAME, token, request, {
		path: '/api/auth',
		maxAge: OAUTH_STATE_TTL_SECONDS
	});
}

export function clearOAuthStateCookie(request: Request): string {
	return buildCookieString(OAUTH_STATE_COOKIE_NAME, '', request, {
		path: '/api/auth',
		maxAge: 0
	});
}

export function providerFromUserId(userId: string): OAuthProvider {
	return typeof userId === 'string' && userId.startsWith('google:') ? 'google' : 'github';
}

export async function upsertOAuthUserAndSession(
	request: Request,
	env: CfEnv,
	profile: {
		provider: OAuthProvider;
		providerId: string;
		login: string;
		name?: string | null;
		avatarUrl?: string;
	}
): Promise<{ user: PublicUser; syncSeq: number; cookieHeader: string }> {
	if (!env.DB) {
		throw new Error('Cloudflare D1 binding (DB) is missing.');
	}
	const now = Date.now();
	const provider: OAuthProvider = profile.provider === 'google' ? 'google' : 'github';
	const userId = `${provider}:${profile.providerId}`;

	await env.DB.prepare(
		`INSERT INTO users (id, login, name, avatar_url, sync_seq, created_at, updated_at)
		 VALUES (?, ?, ?, ?, 0, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   login = excluded.login,
		   name = excluded.name,
		   avatar_url = excluded.avatar_url,
		   updated_at = excluded.updated_at`
	)
		.bind(userId, profile.login, profile.name ?? null, profile.avatarUrl ?? '', now, now)
		.run();

	const row = await env.DB.prepare('SELECT sync_seq FROM users WHERE id = ?')
		.bind(userId)
		.first<{ sync_seq: number }>();

	const secret = getSessionSecret(env);
	const token = await signSessionToken(
		{
			uid: userId,
			login: profile.login,
			provider
		},
		secret
	);

	return {
		user: {
			id: userId,
			provider,
			login: profile.login,
			name: profile.name ?? undefined,
			avatar_url: profile.avatarUrl ?? ''
		},
		syncSeq: Number(row?.sync_seq ?? 0),
		cookieHeader: buildSessionCookie(token, request)
	};
}

export async function upsertGitHubUserAndSession(
	request: Request,
	env: CfEnv,
	ghUser: { id: number | string; login: string; name?: string | null; avatar_url?: string }
): Promise<{ user: PublicUser; syncSeq: number; cookieHeader: string }> {
	return upsertOAuthUserAndSession(request, env, {
		provider: 'github',
		providerId: String(ghUser.id),
		login: ghUser.login,
		name: ghUser.name ?? null,
		avatarUrl: ghUser.avatar_url ?? ''
	});
}

export async function requireAuthenticatedUser(
	request: Request,
	env: CfEnv
): Promise<{ session: SessionPayload; error?: never } | { error: Response; session?: never }> {
	if (!env.DB) {
		return { error: jsonResponse({ error: 'Cloudflare D1 binding (DB) is missing.' }, 500) };
	}
	const secret = getSessionSecret(env);
	if (!secret) {
		return { error: jsonResponse({ error: 'Server session secret is missing.' }, 500) };
	}
	const session = await verifySessionToken(request.headers.get('Cookie'), secret);
	if (!session) {
		return { error: jsonResponse({ error: 'Not signed in.' }, 401) };
	}
	return { session };
}
