import {
	exportWorkspaceSnapshot,
	isValidSnapshot,
	mergeWorkspaceSnapshot,
	type WorkspaceSnapshot
} from './backup';
import { syncWithD1, type SyncUser } from './d1Sync';

const TOKEN_STORAGE_KEY = 'os_github_token_v1';
const GIST_ID_STORAGE_KEY = 'os_github_gist_id_v1';
const LAST_SYNC_STORAGE_KEY = 'os_github_last_sync_v1';
const OAUTH_STATE_STORAGE_KEY = 'os_github_oauth_state_v1';
const OAUTH_TOAST_STORAGE_KEY = 'os_github_oauth_toast_v1';
const GIST_FILENAME = 'os-pawel-study-sync.json';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export interface GitHubUser {
	login: string;
	avatar_url: string;
	name?: string;
}

export interface GistSyncConfig {
	token: string;
	gistId: string | null;
	lastSyncedAt: number | null;
}

export type GistSyncMode = 'merge' | 'push' | 'pull';

export interface GitHubOAuthConfig {
	clientId: string;
	endpoint: string;
}

export interface StoredOAuthState {
	state: string;
	returnTo: string;
	createdAt: number;
}

export type OAuthCallbackResult =
	| {
			status: 'success';
			user: SyncUser;
			serverSeq: number;
			counts: { notes: number; cards: number; revlogs: number };
			returnTo: string;
	  }
	| {
			status: 'error';
			message: string;
			returnTo: string;
	  };

export class GitHubAuthError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'GitHubAuthError';
	}
}

export function getGitHubOAuthConfig(): GitHubOAuthConfig {
	const clientId = (import.meta.env.VITE_GITHUB_CLIENT_ID ?? '').trim();
	const endpoint = (import.meta.env.VITE_GITHUB_OAUTH_ENDPOINT ?? '').trim() || '/api/github-oauth';
	return { clientId, endpoint };
}

export function getGistWebUrl(gistId: string): string {
	return `https://gist.github.com/${encodeURIComponent(gistId)}`;
}

export function loadGitHubAuth(): GistSyncConfig {
	if (typeof window === 'undefined') return { token: '', gistId: null, lastSyncedAt: null };
	try {
		const rawLastSync = window.localStorage.getItem(LAST_SYNC_STORAGE_KEY);
		const parsedLastSync = rawLastSync ? Number(rawLastSync) : NaN;
		return {
			token: window.localStorage.getItem(TOKEN_STORAGE_KEY) ?? '',
			gistId: window.localStorage.getItem(GIST_ID_STORAGE_KEY),
			lastSyncedAt: Number.isFinite(parsedLastSync) && parsedLastSync > 0 ? parsedLastSync : null
		};
	} catch {
		return { token: '', gistId: null, lastSyncedAt: null };
	}
}

export function saveGitHubToken(token: string): void {
	if (typeof window === 'undefined') return;
	try {
		const trimmed = token.trim();
		if (trimmed) window.localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
		else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
	} catch {
		// Ignore restricted storage
	}
}

export function saveGitHubGistId(gistId: string | null): void {
	if (typeof window === 'undefined') return;
	try {
		if (gistId) window.localStorage.setItem(GIST_ID_STORAGE_KEY, gistId);
		else window.localStorage.removeItem(GIST_ID_STORAGE_KEY);
	} catch {
		// Ignore restricted storage
	}
}

export function saveLastGitHubSyncAt(timestamp: number | null): void {
	if (typeof window === 'undefined') return;
	try {
		if (timestamp && Number.isFinite(timestamp)) {
			window.localStorage.setItem(LAST_SYNC_STORAGE_KEY, String(timestamp));
		} else {
			window.localStorage.removeItem(LAST_SYNC_STORAGE_KEY);
		}
	} catch {
		// Ignore restricted storage
	}
}

export function clearGitHubAuth(): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.removeItem(TOKEN_STORAGE_KEY);
		window.localStorage.removeItem(GIST_ID_STORAGE_KEY);
		window.localStorage.removeItem(LAST_SYNC_STORAGE_KEY);
	} catch {
		// Ignore restricted storage
	}
}

export function buildGitHubAuthorizeUrl(params: {
	clientId: string;
	state: string;
	redirectUri: string;
}): string {
	const url = new URL('https://github.com/login/oauth/authorize');
	url.searchParams.set('client_id', params.clientId);
	url.searchParams.set('redirect_uri', params.redirectUri);
	url.searchParams.set('scope', 'gist');
	url.searchParams.set('state', params.state);
	return url.toString();
}

export function stripOAuthParamsFromUrl(href: string): string {
	const url = new URL(href);
	for (const key of ['code', 'state', 'error', 'error_description', 'error_uri']) {
		url.searchParams.delete(key);
	}
	return `${url.pathname}${url.search}${url.hash}`;
}

export function validateOAuthState(
	storedJson: string | null,
	incomingState: string | null,
	now = Date.now()
): { valid: true; returnTo: string } | { valid: false; reason: string; returnTo: string } {
	if (!storedJson) {
		return { valid: false, reason: 'Missing OAuth session state. Please try signing in again.', returnTo: '/' };
	}
	let parsed: Partial<StoredOAuthState>;
	try {
		parsed = JSON.parse(storedJson) as Partial<StoredOAuthState>;
	} catch {
		return { valid: false, reason: 'Invalid OAuth session state.', returnTo: '/' };
	}
	const returnTo =
		typeof parsed.returnTo === 'string' &&
		parsed.returnTo.startsWith('/') &&
		!parsed.returnTo.startsWith('//')
			? parsed.returnTo
			: '/';
	if (!incomingState || !parsed.state || parsed.state !== incomingState) {
		return { valid: false, reason: 'OAuth state mismatch. Please try signing in again.', returnTo };
	}
	if (typeof parsed.createdAt !== 'number' || now - parsed.createdAt > OAUTH_STATE_TTL_MS) {
		return { valid: false, reason: 'GitHub sign-in timed out. Please try again.', returnTo };
	}
	return { valid: true, returnTo };
}

function generateOAuthState(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function startGitHubOAuth(clientIdOverride?: string): void {
	if (typeof window === 'undefined') return;
	const { clientId: envClientId } = getGitHubOAuthConfig();
	const clientId = (clientIdOverride ?? envClientId).trim();
	if (!clientId) {
		throw new Error('GitHub OAuth Client ID is not configured.');
	}

	const state = generateOAuthState();
	const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
	const stored: StoredOAuthState = { state, returnTo, createdAt: Date.now() };
	window.sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, JSON.stringify(stored));

	const redirectUri = `${window.location.origin}/`;
	window.location.assign(buildGitHubAuthorizeUrl({ clientId, state, redirectUri }));
}

export function saveOAuthToast(message: string): void {
	if (typeof window === 'undefined') return;
	try {
		window.sessionStorage.setItem(OAUTH_TOAST_STORAGE_KEY, message);
	} catch {
		// Ignore restricted storage
	}
}

export function consumeOAuthToast(): string | null {
	if (typeof window === 'undefined') return null;
	try {
		const msg = window.sessionStorage.getItem(OAUTH_TOAST_STORAGE_KEY);
		if (msg) window.sessionStorage.removeItem(OAUTH_TOAST_STORAGE_KEY);
		return msg;
	} catch {
		return null;
	}
}

async function exchangeOAuthCode(
	code: string,
	redirectUri: string,
	endpoint: string
): Promise<{ user: SyncUser; syncSeq: number }> {
	const res = await fetch(endpoint, {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ code, redirect_uri: redirectUri })
	});

	const data = (await res.json().catch(() => ({}))) as {
		user?: SyncUser;
		syncSeq?: number;
		error?: string;
		error_description?: string;
	};
	if (!res.ok || data.error || !data.user) {
		throw new Error(data.error_description || data.error || `OAuth exchange failed (${res.status}).`);
	}
	return { user: data.user, syncSeq: Number(data.syncSeq ?? 0) };
}

export async function completeGitHubOAuthCallback(): Promise<OAuthCallbackResult | null> {
	if (typeof window === 'undefined') return null;

	const params = new URLSearchParams(window.location.search);
	const code = params.get('code');
	const incomingState = params.get('state');
	const oauthError = params.get('error');
	const oauthErrorDesc = params.get('error_description');

	if (!code && !oauthError) return null;

	const storedJson = window.sessionStorage.getItem(OAUTH_STATE_STORAGE_KEY);
	window.sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY);

	const cleanedRelativeUrl = stripOAuthParamsFromUrl(window.location.href);
	window.history.replaceState(window.history.state, '', cleanedRelativeUrl);

	const stateCheck = validateOAuthState(storedJson, incomingState);
	if (oauthError) {
		return {
			status: 'error',
			message: oauthErrorDesc || `GitHub authorization cancelled (${oauthError}).`,
			returnTo: stateCheck.returnTo
		};
	}

	if (!stateCheck.valid) {
		return {
			status: 'error',
			message: stateCheck.reason,
			returnTo: stateCheck.returnTo
		};
	}

	if (!code) {
		return {
			status: 'error',
			message: 'Missing GitHub authorization code.',
			returnTo: stateCheck.returnTo
		};
	}

	try {
		const { endpoint } = getGitHubOAuthConfig();
		const redirectUri = `${window.location.origin}/`;
		const { user } = await exchangeOAuthCode(code, redirectUri, endpoint);
		clearGitHubAuth();

		const syncRes = await syncWithD1({ mode: 'merge' });

		return {
			status: 'success',
			user,
			serverSeq: syncRes.serverSeq,
			counts: syncRes.counts,
			returnTo: stateCheck.returnTo
		};
	} catch (err) {
		return {
			status: 'error',
			message: err instanceof Error ? err.message : 'GitHub sign-in failed.',
			returnTo: stateCheck.returnTo
		};
	}
}

async function ghFetch(path: string, token: string, init: RequestInit = {}): Promise<Response> {
	const res = await fetch(`https://api.github.com${path}`, {
		cache: 'no-store',
		...init,
		headers: {
			Accept: 'application/vnd.github+json',
			Authorization: `Bearer ${token}`,
			'X-GitHub-Api-Version': '2022-11-28',
			...(init.headers ?? {})
		}
	});
	if (res.status === 401) {
		throw new GitHubAuthError('GitHub token expired or revoked. Please sign in again.');
	}
	if (!res.ok) {
		const text = await res.text().catch(() => '');
		throw new Error(`GitHub API ${res.status}: ${text.slice(0, 160) || res.statusText}`);
	}
	return res;
}

export async function verifyGitHubUser(token: string): Promise<GitHubUser> {
	const res = await ghFetch('/user', token);
	return (await res.json()) as GitHubUser;
}

export interface GitHubGist {
	id: string;
	files: Record<string, { content?: string; raw_url?: string; truncated?: boolean }>;
	updated_at: string;
}

export function pickLatestSyncGist<T extends { id: string; files?: Record<string, unknown>; updated_at: string }>(
	gists: T[]
): T | undefined {
	return [...gists]
		.filter((g) => Boolean(g.files?.[GIST_FILENAME]))
		.sort((a, b) => (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0))[0];
}

export async function findOrCreateSyncGist(
	token: string,
	knownGistId: string | null,
	options: { preferLatest?: boolean } = {}
): Promise<GitHubGist> {
	if (knownGistId && !options.preferLatest) {
		try {
			const res = await ghFetch(`/gists/${knownGistId}`, token);
			return (await res.json()) as GitHubGist;
		} catch (err) {
			if (err instanceof GitHubAuthError) throw err;
			// Fall back to searching user's gists if the cached ID was deleted or moved
		}
	}

	const listRes = await ghFetch('/gists?per_page=100', token);
	const gists = (await listRes.json()) as GitHubGist[];
	const existing = pickLatestSyncGist(gists);
	if (existing) {
		const targetId =
			knownGistId && existing.id === knownGistId ? knownGistId : existing.id;
		const fullRes = await ghFetch(`/gists/${targetId}`, token);
		const full = (await fullRes.json()) as GitHubGist;
		saveGitHubGistId(full.id);
		return full;
	}

	if (knownGistId) {
		try {
			const res = await ghFetch(`/gists/${knownGistId}`, token);
			return (await res.json()) as GitHubGist;
		} catch (err) {
			if (err instanceof GitHubAuthError) throw err;
		}
	}

	const snapshot = await exportWorkspaceSnapshot();
	const createRes = await ghFetch('/gists', token, {
		method: 'POST',
		body: JSON.stringify({
			description: 'os.pawel.in — Personal Notes, FSRS Cards & Progress Sync',
			public: false,
			files: {
				[GIST_FILENAME]: {
					content: JSON.stringify(snapshot)
				}
			}
		})
	});
	const created = (await createRes.json()) as GitHubGist;
	saveGitHubGistId(created.id);
	return created;
}

export async function syncWithGitHubGist(
	token: string,
	knownGistId: string | null,
	options: { mode?: GistSyncMode; preferLatest?: boolean } = {}
): Promise<{
	gistId: string;
	syncedAt: number;
	counts: { notes: number; cards: number; revlogs: number };
}> {
	const mode = options.mode ?? 'merge';
	const gist = await findOrCreateSyncGist(token, knownGistId, {
		preferLatest: options.preferLatest ?? mode === 'pull'
	});
	const file = gist.files?.[GIST_FILENAME];
	let remoteContent = file?.truncated ? undefined : file?.content;

	if (!remoteContent && file?.raw_url) {
		const rawRes = await fetch(file.raw_url, { cache: 'no-store' });
		if (rawRes.ok) remoteContent = await rawRes.text();
	}

	if (file?.truncated && !remoteContent) {
		throw new Error('Remote Gist backup is over 1 MB and could not be downloaded cleanly.');
	}

	if (mode === 'pull') {
		if (!remoteContent) {
			throw new Error('Remote Gist has no backup snapshot yet.');
		}
		const parsed = JSON.parse(remoteContent) as WorkspaceSnapshot;
		if (!isValidSnapshot(parsed)) {
			throw new Error('Remote Gist snapshot format is invalid.');
		}
		const counts = await mergeWorkspaceSnapshot(parsed, 'replace');
		const syncedAt = Date.now();
		saveLastGitHubSyncAt(syncedAt);
		return { gistId: gist.id, syncedAt, counts };
	}

	if (mode === 'merge' && remoteContent) {
		try {
			const parsed = JSON.parse(remoteContent) as WorkspaceSnapshot;
			if (isValidSnapshot(parsed)) {
				await mergeWorkspaceSnapshot(parsed, 'merge');
			}
		} catch {
			// Ignore unparseable remote file and overwrite with clean local snapshot
		}
	}

	const snapshotToPush = await exportWorkspaceSnapshot();
	await ghFetch(`/gists/${gist.id}`, token, {
		method: 'PATCH',
		body: JSON.stringify({
			files: {
				[GIST_FILENAME]: {
					content: JSON.stringify(snapshotToPush)
				}
			}
		})
	});

	const syncedAt = Date.now();
	saveLastGitHubSyncAt(syncedAt);

	return {
		gistId: gist.id,
		syncedAt,
		counts: {
			notes: snapshotToPush.notes.length,
			cards: snapshotToPush.cards.length,
			revlogs: snapshotToPush.revlogs.length
		}
	};
}
