/**
 * Cloudflare Pages Function for GitHub OAuth code -> D1 user upsert & HttpOnly session cookie.
 * Route: POST /api/github-oauth
 */
import {
	getSessionSecret,
	jsonResponse,
	upsertGitHubUserAndSession
} from '../_lib/session.js';

export async function onRequestPost(context) {
	const { request, env } = context;
	const clientId = env.GITHUB_CLIENT_ID || env.VITE_GITHUB_CLIENT_ID;
	const clientSecret = env.GITHUB_CLIENT_SECRET;

	if (!clientId || !clientSecret) {
		return jsonResponse(
			{ error: 'Server missing GITHUB_CLIENT_ID or GITHUB_CLIENT_SECRET.' },
			500
		);
	}
	if (!env.DB || !getSessionSecret(env)) {
		return jsonResponse(
			{ error: 'Server missing D1 database binding (DB) or session secret.' },
			500
		);
	}

	try {
		const payload = await request.json();
		const code = typeof payload?.code === 'string' ? payload.code.trim() : '';
		const redirectUri =
			typeof payload?.redirect_uri === 'string' ? payload.redirect_uri.trim() : '';

		if (!code) {
			return jsonResponse({ error: 'Missing OAuth authorization code.' }, 400);
		}

		const ghBody = {
			client_id: clientId,
			client_secret: clientSecret,
			code
		};
		if (redirectUri) {
			ghBody.redirect_uri = redirectUri;
		}

		const ghRes = await fetch('https://github.com/login/oauth/access_token', {
			method: 'POST',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				'User-Agent': 'os-pawel-in-oauth'
			},
			body: JSON.stringify(ghBody)
		});

		const data = await ghRes.json();
		if (!ghRes.ok || data.error || !data.access_token) {
			return jsonResponse(
				{
					error: data.error_description || data.error || 'GitHub OAuth token exchange failed.'
				},
				ghRes.ok ? 400 : ghRes.status
			);
		}

		const userRes = await fetch('https://api.github.com/user', {
			headers: {
				Accept: 'application/vnd.github+json',
				Authorization: `Bearer ${data.access_token}`,
				'X-GitHub-Api-Version': '2022-11-28',
				'User-Agent': 'os-pawel-in-oauth'
			}
		});

		if (!userRes.ok) {
			return jsonResponse({ error: 'Failed to load GitHub profile.' }, 502);
		}

		const ghUser = await userRes.json();
		if (!ghUser?.id || !ghUser?.login) {
			return jsonResponse({ error: 'Invalid GitHub user profile response.' }, 502);
		}

		const sessionResult = await upsertGitHubUserAndSession(request, env, ghUser);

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
			{ error: err instanceof Error ? err.message : 'OAuth exchange failed.' },
			500
		);
	}
}
