/**
 * Shared WebCrypto HMAC-SHA256 session cookie & JSON response helpers
 * for Cloudflare Pages Functions.
 */

const COOKIE_NAME = 'os_session';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const enc = new TextEncoder();
const dec = new TextDecoder();

export function jsonResponse(body, status = 200, extraHeaders = {}) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			'Content-Type': 'application/json;charset=utf-8',
			'Cache-Control': 'no-store',
			...extraHeaders
		}
	});
}

function toBase64Url(bytes) {
	let binary = '';
	for (let i = 0; i < bytes.length; i += 1) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
	const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
	const binary = atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

export function getSessionSecret(env) {
	return env.SESSION_SECRET || env.GITHUB_CLIENT_SECRET || '';
}

async function importHmacKey(secret) {
	const keyMaterial = await crypto.subtle.digest(
		'SHA-256',
		enc.encode(`os-pawel-session-v1:${secret}`)
	);
	return crypto.subtle.importKey(
		'raw',
		keyMaterial,
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign', 'verify']
	);
}

export async function signSessionToken(payload, secret) {
	const data = toBase64Url(enc.encode(JSON.stringify(payload)));
	const key = await importHmacKey(secret);
	const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
	return `${data}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifySessionToken(cookieHeader, secret) {
	if (!cookieHeader || !secret) return null;
	const match = cookieHeader.match(/(?:^|;\s*)os_session=([^;]+)/);
	if (!match) return null;

	const parts = match[1].split('.');
	if (parts.length !== 2) return null;
	const [data, sig] = parts;
	if (!data || !sig) return null;

	try {
		const key = await importHmacKey(secret);
		const sigBytes = fromBase64Url(sig);
		const valid = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(data));
		if (!valid) return null;

		const parsed = JSON.parse(dec.decode(fromBase64Url(data)));
		if (!parsed || typeof parsed.uid !== 'string' || typeof parsed.exp !== 'number') {
			return null;
		}
		if (parsed.exp <= Date.now()) return null;
		return parsed;
	} catch {
		return null;
	}
}

export function buildSessionCookie(token, request) {
	const isHttps = new URL(request.url).protocol === 'https:';
	const parts = [
		`${COOKIE_NAME}=${token}`,
		'HttpOnly',
		'Path=/',
		'SameSite=Lax',
		`Max-Age=${SESSION_TTL_SECONDS}`
	];
	if (isHttps) parts.push('Secure');
	return parts.join('; ');
}

export function clearSessionCookie(request) {
	const isHttps = new URL(request.url).protocol === 'https:';
	const parts = [`${COOKIE_NAME}=`, 'HttpOnly', 'Path=/', 'SameSite=Lax', 'Max-Age=0'];
	if (isHttps) parts.push('Secure');
	return parts.join('; ');
}

export async function upsertGitHubUserAndSession(request, env, ghUser) {
	const now = Date.now();
	const userId = `github:${ghUser.id}`;

	await env.DB.prepare(
		`INSERT INTO users (id, login, name, avatar_url, sync_seq, created_at, updated_at)
		 VALUES (?, ?, ?, ?, 0, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   login = excluded.login,
		   name = excluded.name,
		   avatar_url = excluded.avatar_url,
		   updated_at = excluded.updated_at`
	)
		.bind(userId, ghUser.login, ghUser.name ?? null, ghUser.avatar_url ?? '', now, now)
		.run();

	const row = await env.DB.prepare('SELECT sync_seq FROM users WHERE id = ?')
		.bind(userId)
		.first();

	const secret = getSessionSecret(env);
	const token = await signSessionToken(
		{
			uid: userId,
			login: ghUser.login,
			exp: now + SESSION_TTL_SECONDS * 1000
		},
		secret
	);

	return {
		user: {
			id: userId,
			login: ghUser.login,
			name: ghUser.name ?? undefined,
			avatar_url: ghUser.avatar_url ?? ''
		},
		syncSeq: Number(row?.sync_seq ?? 0),
		cookieHeader: buildSessionCookie(token, request)
	};
}

export async function requireAuthenticatedUser(request, env) {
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
