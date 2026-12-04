/**
 * Returns the currently signed-in user session from the HttpOnly cookie + D1.
 * Route: GET /api/auth/me
 */
import {
	clearSessionCookie,
	getSessionSecret,
	jsonResponse,
	verifySessionToken
} from '../../_lib/session.js';

export async function onRequestGet({ request, env }) {
	const secret = getSessionSecret(env);
	if (!env.DB || !secret) {
		return jsonResponse({ authenticated: false, user: null, syncSeq: 0 });
	}

	const session = await verifySessionToken(request.headers.get('Cookie'), secret);
	if (!session) {
		return jsonResponse({ authenticated: false, user: null, syncSeq: 0 });
	}

	const row = await env.DB.prepare(
		'SELECT id, login, name, avatar_url, sync_seq FROM users WHERE id = ?'
	)
		.bind(session.uid)
		.first();

	if (!row) {
		return jsonResponse(
			{ authenticated: false, user: null, syncSeq: 0 },
			200,
			{ 'Set-Cookie': clearSessionCookie(request) }
		);
	}

	return jsonResponse({
		authenticated: true,
		user: {
			id: row.id,
			login: row.login,
			name: row.name ?? undefined,
			avatar_url: row.avatar_url ?? ''
		},
		syncSeq: Number(row.sync_seq ?? 0)
	});
}
