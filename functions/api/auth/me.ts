/**
 * Returns the currently signed-in user session + configured OAuth providers.
 * Route: GET /api/auth/me
 */
import {
	clearSessionCookie,
	getConfiguredProviders,
	getSessionSecret,
	jsonResponse,
	providerFromUserId,
	verifySessionToken
} from '../../_lib/session';
import type { CfContext } from '../../_lib/types';

export async function onRequestGet({ request, env }: CfContext): Promise<Response> {
	const providers = getConfiguredProviders(env);
	const secret = getSessionSecret(env);
	if (!env.DB || !secret) {
		return jsonResponse({ authenticated: false, user: null, syncSeq: 0, providers });
	}

	const session = await verifySessionToken(request.headers.get('Cookie'), secret);
	if (!session) {
		return jsonResponse({ authenticated: false, user: null, syncSeq: 0, providers });
	}

	const row = await env.DB.prepare(
		'SELECT id, login, name, avatar_url, sync_seq FROM users WHERE id = ?'
	)
		.bind(session.uid)
		.first<{
			id: string;
			login: string;
			name: string | null;
			avatar_url: string | null;
			sync_seq: number;
		}>();

	if (!row) {
		return jsonResponse(
			{ authenticated: false, user: null, syncSeq: 0, providers },
			200,
			{ 'Set-Cookie': clearSessionCookie(request) }
		);
	}

	return jsonResponse({
		authenticated: true,
		user: {
			id: row.id,
			provider: providerFromUserId(row.id),
			login: row.login,
			name: row.name ?? undefined,
			avatar_url: row.avatar_url ?? ''
		},
		syncSeq: Number(row.sync_seq ?? 0),
		providers
	});
}
