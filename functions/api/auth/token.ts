/**
 * Fallback sign-in using a GitHub Personal Access Token (e.g. local dev without OAuth App).
 * Verifies the PAT once on the server, upserts the D1 user, and sets the HttpOnly session cookie
 * without storing the PAT.
 * Route: POST /api/auth/token
 */
import {
	getSessionSecret,
	jsonResponse,
	upsertGitHubUserAndSession
} from '../../_lib/session';
import type { CfContext } from '../../_lib/types';

export async function onRequestPost({ request, env }: CfContext): Promise<Response> {
	if (!env.DB || !getSessionSecret(env)) {
		return jsonResponse(
			{ error: 'Server missing D1 database binding (DB) or session secret.' },
			500
		);
	}

	try {
		const payload = (await request.json()) as { token?: unknown };
		const token = typeof payload?.token === 'string' ? payload.token.trim() : '';
		if (!token) {
			return jsonResponse({ error: 'Missing GitHub token.' }, 400);
		}

		const userRes = await fetch('https://api.github.com/user', {
			headers: {
				Accept: 'application/vnd.github+json',
				Authorization: `Bearer ${token}`,
				'X-GitHub-Api-Version': '2022-11-28',
				'User-Agent': 'os-pawel-in-oauth'
			}
		});

		if (userRes.status === 401) {
			return jsonResponse({ error: 'Invalid or expired GitHub token.' }, 401);
		}
		if (!userRes.ok) {
			return jsonResponse({ error: `GitHub API error (${userRes.status}).` }, 502);
		}

		const ghUser = (await userRes.json()) as {
			id?: number | string;
			login?: string;
			name?: string | null;
			avatar_url?: string;
		};
		if (!ghUser?.id || !ghUser?.login) {
			return jsonResponse({ error: 'Invalid GitHub user response.' }, 502);
		}

		const sessionResult = await upsertGitHubUserAndSession(request, env, {
			id: ghUser.id,
			login: ghUser.login,
			name: ghUser.name ?? null,
			avatar_url: ghUser.avatar_url ?? ''
		});
		return jsonResponse(
			{
				user: sessionResult.user,
				syncSeq: sessionResult.syncSeq
			},
			200,
			{ 'Set-Cookie': sessionResult.cookieHeader }
		);
	} catch (err) {
		return jsonResponse(
			{ error: err instanceof Error ? err.message : 'Token verification failed.' },
			500
		);
	}
}
