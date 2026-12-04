/**
 * OAuth 2.0 / OpenID Connect handlers powered by oauth4webapi for Google & GitHub.
 */
import * as oauth from 'oauth4webapi';
import {
	buildOAuthStateCookie,
	clearOAuthStateCookie,
	getSessionSecret,
	jsonResponse,
	sanitizeReturnTo,
	signOAuthStateToken,
	upsertOAuthUserAndSession,
	verifyOAuthStateToken
} from './session';
import type { CfContext, CfEnv, OAuthProvider } from './types';

const GOOGLE_AS: oauth.AuthorizationServer = {
	issuer: 'https://accounts.google.com',
	authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
	token_endpoint: 'https://oauth2.googleapis.com/token',
	jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
	userinfo_endpoint: 'https://openidconnect.googleapis.com/v1/userinfo'
};

const GITHUB_AS: oauth.AuthorizationServer = {
	issuer: 'https://github.com',
	authorization_endpoint: 'https://github.com/login/oauth/authorize',
	token_endpoint: 'https://github.com/login/oauth/access_token'
};

function getProviderConfig(provider: OAuthProvider, env: CfEnv) {
	if (provider === 'google') {
		return {
			name: 'google' as const,
			as: GOOGLE_AS,
			clientId: String(env.GOOGLE_CLIENT_ID || '').trim(),
			clientSecret: String(env.GOOGLE_CLIENT_SECRET || '').trim(),
			scope: 'openid email profile',
			useNonce: true
		};
	}
	return {
		name: 'github' as const,
		as: GITHUB_AS,
		clientId: String(env.GITHUB_CLIENT_ID || env.VITE_GITHUB_CLIENT_ID || '').trim(),
		clientSecret: String(env.GITHUB_CLIENT_SECRET || '').trim(),
		scope: 'read:user user:email',
		useNonce: false
	};
}

function redirectWithQuery(
	origin: string,
	returnTo: string,
	key: string,
	value: string,
	extraCookies: string[] = []
): Response {
	const target = new URL(sanitizeReturnTo(returnTo), origin);
	target.searchParams.set(key, value);
	const headers = new Headers({ Location: `${target.pathname}${target.search}${target.hash}` });
	for (const c of extraCookies) {
		if (c) headers.append('Set-Cookie', c);
	}
	return new Response(null, { status: 302, headers });
}

export async function handleOAuthStart(
	providerName: OAuthProvider,
	{ request, env }: CfContext
): Promise<Response> {
	const cfg = getProviderConfig(providerName, env);
	const secret = getSessionSecret(env);

	if (!env.DB || !secret) {
		return jsonResponse({ error: 'Server missing D1 database binding (DB) or session secret.' }, 500);
	}
	if (!cfg.clientId || !cfg.clientSecret) {
		return jsonResponse({ error: `${providerName} OAuth is not configured on the server.` }, 500);
	}

	const url = new URL(request.url);
	const returnTo = sanitizeReturnTo(url.searchParams.get('returnTo'));
	const redirectUri = `${url.origin}/api/auth/${cfg.name}/callback`;

	const state = oauth.generateRandomState();
	const codeVerifier = oauth.generateRandomCodeVerifier();
	const codeChallenge = await oauth.calculatePKCECodeChallenge(codeVerifier);
	const nonce = cfg.useNonce ? oauth.generateRandomNonce() : undefined;

	const authUrl = new URL(cfg.as.authorization_endpoint!);
	authUrl.searchParams.set('client_id', cfg.clientId);
	authUrl.searchParams.set('redirect_uri', redirectUri);
	authUrl.searchParams.set('response_type', 'code');
	authUrl.searchParams.set('scope', cfg.scope);
	authUrl.searchParams.set('state', state);
	authUrl.searchParams.set('code_challenge', codeChallenge);
	authUrl.searchParams.set('code_challenge_method', 'S256');
	if (nonce) {
		authUrl.searchParams.set('nonce', nonce);
	}

	const stateToken = await signOAuthStateToken(
		{
			provider: cfg.name,
			state,
			codeVerifier,
			nonce,
			returnTo
		},
		secret
	);

	const headers = new Headers({
		Location: authUrl.toString(),
		'Cache-Control': 'no-store'
	});
	headers.append('Set-Cookie', buildOAuthStateCookie(stateToken, request));
	return new Response(null, { status: 302, headers });
}

export async function handleOAuthCallback(
	providerName: OAuthProvider,
	{ request, env }: CfContext,
	options: { fetchImpl?: typeof fetch } = {}
): Promise<Response> {
	const cfg = getProviderConfig(providerName, env);
	const secret = getSessionSecret(env);
	const url = new URL(request.url);
	const clearState = clearOAuthStateCookie(request);

	if (!env.DB || !secret) {
		return jsonResponse({ error: 'Server missing D1 database binding (DB) or session secret.' }, 500);
	}
	if (!cfg.clientId || !cfg.clientSecret) {
		return jsonResponse({ error: `${providerName} OAuth is not configured on the server.` }, 500);
	}

	const savedState = await verifyOAuthStateToken(request.headers.get('Cookie'), secret);
	if (!savedState || savedState.provider !== cfg.name) {
		return redirectWithQuery(
			url.origin,
			'/',
			'auth_error',
			'OAuth session expired or invalid. Please try signing in again.',
			[clearState]
		);
	}

	const returnTo = savedState.returnTo;

	try {
		const client: oauth.Client = {
			client_id: cfg.clientId,
			token_endpoint_auth_method: 'client_secret_post'
		};
		const clientAuth = oauth.ClientSecretPost(cfg.clientSecret);
		const fetchImpl = options.fetchImpl ?? globalThis.fetch;

		const params = oauth.validateAuthResponse(cfg.as, client, url, savedState.state);
		const redirectUri = `${url.origin}/api/auth/${cfg.name}/callback`;

		const tokenResponse = await oauth.authorizationCodeGrantRequest(
			cfg.as,
			client,
			clientAuth,
			params,
			redirectUri,
			savedState.codeVerifier,
			{
				headers: { Accept: 'application/json' },
				[oauth.customFetch]: fetchImpl
			}
		);

		const tokenResult = await oauth.processAuthorizationCodeResponse(
			cfg.as,
			client,
			tokenResponse,
			cfg.useNonce
				? {
						expectedNonce: savedState.nonce,
						requireIdToken: true
					}
				: undefined
		);

		let profile: {
			provider: OAuthProvider;
			providerId: string;
			login: string;
			name?: string | null;
			avatarUrl?: string;
		};

		if (cfg.name === 'google') {
			const claims = oauth.getValidatedIdTokenClaims(tokenResult);
			if (!claims?.sub) {
				throw new Error('Google ID token missing subject claim.');
			}
			let name = typeof claims.name === 'string' ? claims.name : undefined;
			let email = typeof claims.email === 'string' ? claims.email : undefined;
			let picture = typeof claims.picture === 'string' ? claims.picture : undefined;

			if (!name || !picture) {
				try {
					const userInfoRes = await oauth.userInfoRequest(
						cfg.as,
						client,
						tokenResult.access_token,
						{ [oauth.customFetch]: fetchImpl }
					);
					const info = await oauth.processUserInfoResponse(
						cfg.as,
						client,
						claims.sub,
						userInfoRes
					);
					name = name || (typeof info.name === 'string' ? info.name : undefined);
					email = email || (typeof info.email === 'string' ? info.email : undefined);
					picture = picture || (typeof info.picture === 'string' ? info.picture : undefined);
				} catch {
					// Keep ID token claims if optional userinfo fetch fails
				}
			}

			profile = {
				provider: 'google',
				providerId: String(claims.sub),
				login: email || name || String(claims.sub),
				name: name ?? null,
				avatarUrl: picture ?? ''
			};
		} else {
			const userRes = await fetchImpl('https://api.github.com/user', {
				headers: {
					Accept: 'application/vnd.github+json',
					Authorization: `Bearer ${tokenResult.access_token}`,
					'X-GitHub-Api-Version': '2022-11-28',
					'User-Agent': 'os-pawel-in-oauth'
				}
			});
			if (!userRes.ok) {
				throw new Error(`Failed to load GitHub profile (${userRes.status}).`);
			}
			const ghUser = (await userRes.json()) as {
				id?: number | string;
				login?: string;
				name?: string | null;
				avatar_url?: string;
			};
			if (!ghUser?.id || !ghUser?.login) {
				throw new Error('Invalid GitHub user profile response.');
			}
			profile = {
				provider: 'github',
				providerId: String(ghUser.id),
				login: ghUser.login,
				name: ghUser.name ?? null,
				avatarUrl: ghUser.avatar_url ?? ''
			};
		}

		const sessionResult = await upsertOAuthUserAndSession(request, env, profile);
		return redirectWithQuery(url.origin, returnTo, 'auth_ok', cfg.name, [
			clearState,
			sessionResult.cookieHeader
		]);
	} catch (err) {
		const message =
			err instanceof oauth.AuthorizationResponseError
				? err.error_description || `Sign-in cancelled (${err.error}).`
				: err instanceof Error
					? err.message
					: 'OAuth sign-in failed.';
		return redirectWithQuery(url.origin, returnTo, 'auth_error', message, [clearState]);
	}
}
