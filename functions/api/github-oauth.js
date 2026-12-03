/**
 * Cloudflare Pages Function for GitHub OAuth code -> access_token exchange.
 * Deployed automatically alongside the static build at POST /api/github-oauth.
 *
 * Configure in Cloudflare Pages (or `.dev.vars` for local `wrangler pages dev`):
 *   - GITHUB_CLIENT_ID (env var)
 *   - GITHUB_CLIENT_SECRET (secret: `wrangler pages secret put GITHUB_CLIENT_SECRET`)
 */

function jsonResponse(body, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			'Content-Type': 'application/json;charset=utf-8',
			'Cache-Control': 'no-store'
		}
	});
}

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

		return jsonResponse({
			access_token: data.access_token,
			token_type: data.token_type,
			scope: data.scope
		});
	} catch (err) {
		return jsonResponse(
			{ error: err instanceof Error ? err.message : 'OAuth exchange failed.' },
			500
		);
	}
}
