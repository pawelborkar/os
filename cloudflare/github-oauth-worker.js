/**
 * Optional Cloudflare Worker for 1-click GitHub OAuth code -> token exchange
 * (GitHub OAuth web flow requires a client_secret, which must never ship in client JS).
 *
 * Deploy with: `wrangler secret put GITHUB_CLIENT_SECRET`
 * Vars: GITHUB_CLIENT_ID, ALLOWED_ORIGIN="https://os.pawel.in"
 */
export default {
	async fetch(request, env) {
		const origin = request.headers.get('Origin') || '';
		const allowed = env.ALLOWED_ORIGIN || 'https://os.pawel.in';
		const corsHeaders = {
			'Access-Control-Allow-Origin': origin === allowed ? allowed : '',
			'Access-Control-Allow-Methods': 'POST, OPTIONS',
			'Access-Control-Allow-Headers': 'Content-Type'
		};

		if (request.method === 'OPTIONS') {
			return new Response(null, { status: 204, headers: corsHeaders });
		}

		if (request.method !== 'POST') {
			return new Response('Method Not Allowed', { status: 405, headers: corsHeaders });
		}

		try {
			const { code } = await request.json();
			if (!code || typeof code !== 'string') {
				return Response.json({ error: 'Missing code' }, { status: 400, headers: corsHeaders });
			}

			const ghRes = await fetch('https://github.com/login/oauth/access_token', {
				method: 'POST',
				headers: {
					Accept: 'application/json',
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					client_id: env.GITHUB_CLIENT_ID,
					client_secret: env.GITHUB_CLIENT_SECRET,
					code
				})
			});

			const data = await ghRes.json();
			return Response.json(data, { status: ghRes.status, headers: corsHeaders });
		} catch (err) {
			return Response.json(
				{ error: err instanceof Error ? err.message : 'OAuth exchange failed' },
				{ status: 500, headers: corsHeaders }
			);
		}
	}
};
