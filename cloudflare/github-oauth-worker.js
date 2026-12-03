/**
 * Standalone Cloudflare Worker for GitHub OAuth code -> token exchange
 * (use this if hosting the frontend outside Cloudflare Pages, e.g. GitHub Pages).
 * When hosting on Cloudflare Pages, `functions/api/github-oauth.js` handles `/api/github-oauth`
 * on the same origin without needing CORS.
 *
 * Deploy with: `wrangler secret put GITHUB_CLIENT_SECRET`
 * Vars: GITHUB_CLIENT_ID, ALLOWED_ORIGIN="https://os.pawel.in"
 */
export default {
	async fetch(request, env) {
		const origin = request.headers.get('Origin') || '';
		const allowedOrigins = (env.ALLOWED_ORIGIN || 'https://os.pawel.in')
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
		const allowOrigin = allowedOrigins.includes(origin) ? origin : allowedOrigins[0] || '';
		const corsHeaders = {
			'Access-Control-Allow-Origin': allowOrigin,
			'Access-Control-Allow-Methods': 'POST, OPTIONS',
			'Access-Control-Allow-Headers': 'Content-Type',
			'Cache-Control': 'no-store'
		};

		if (request.method === 'OPTIONS') {
			return new Response(null, { status: 204, headers: corsHeaders });
		}

		if (request.method !== 'POST') {
			return new Response('Method Not Allowed', { status: 405, headers: corsHeaders });
		}

		const clientId = env.GITHUB_CLIENT_ID || env.VITE_GITHUB_CLIENT_ID;
		const clientSecret = env.GITHUB_CLIENT_SECRET;

		if (!clientId || !clientSecret) {
			return Response.json(
				{ error: 'Server missing GITHUB_CLIENT_ID or GITHUB_CLIENT_SECRET.' },
				{ status: 500, headers: corsHeaders }
			);
		}

		try {
			const payload = await request.json();
			const code = typeof payload?.code === 'string' ? payload.code.trim() : '';
			const redirectUri =
				typeof payload?.redirect_uri === 'string' ? payload.redirect_uri.trim() : '';

			if (!code) {
				return Response.json(
					{ error: 'Missing OAuth authorization code.' },
					{ status: 400, headers: corsHeaders }
				);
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
				return Response.json(
					{
						error: data.error_description || data.error || 'GitHub OAuth token exchange failed.'
					},
					{ status: ghRes.ok ? 400 : ghRes.status, headers: corsHeaders }
				);
			}

			return Response.json(
				{
					access_token: data.access_token,
					token_type: data.token_type,
					scope: data.scope
				},
				{ status: 200, headers: corsHeaders }
			);
		} catch (err) {
			return Response.json(
				{ error: err instanceof Error ? err.message : 'OAuth exchange failed' },
				{ status: 500, headers: corsHeaders }
			);
		}
	}
};
