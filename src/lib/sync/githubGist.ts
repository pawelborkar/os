import {
	exportWorkspaceSnapshot,
	isValidSnapshot,
	mergeWorkspaceSnapshot,
	type WorkspaceSnapshot
} from './backup';

const TOKEN_STORAGE_KEY = 'os_github_token_v1';
const GIST_ID_STORAGE_KEY = 'os_github_gist_id_v1';
const GIST_FILENAME = 'os-pawel-study-sync.json';

export interface GitHubUser {
	login: string;
	avatar_url: string;
	name?: string;
}

export interface GistSyncConfig {
	token: string;
	gistId: string | null;
}

export function loadGitHubAuth(): GistSyncConfig {
	if (typeof window === 'undefined') return { token: '', gistId: null };
	return {
		token: window.localStorage.getItem(TOKEN_STORAGE_KEY) ?? '',
		gistId: window.localStorage.getItem(GIST_ID_STORAGE_KEY)
	};
}

export function saveGitHubToken(token: string): void {
	if (typeof window === 'undefined') return;
	const trimmed = token.trim();
	if (trimmed) window.localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
	else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export function saveGitHubGistId(gistId: string | null): void {
	if (typeof window === 'undefined') return;
	if (gistId) window.localStorage.setItem(GIST_ID_STORAGE_KEY, gistId);
	else window.localStorage.removeItem(GIST_ID_STORAGE_KEY);
}

export function clearGitHubAuth(): void {
	if (typeof window === 'undefined') return;
	window.localStorage.removeItem(TOKEN_STORAGE_KEY);
	window.localStorage.removeItem(GIST_ID_STORAGE_KEY);
}

async function ghFetch(path: string, token: string, init: RequestInit = {}): Promise<Response> {
	const res = await fetch(`https://api.github.com${path}`, {
		...init,
		headers: {
			Accept: 'application/vnd.github+json',
			Authorization: `Bearer ${token}`,
			'X-GitHub-Api-Version': '2022-11-28',
			...(init.headers ?? {})
		}
	});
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

interface GitHubGist {
	id: string;
	files: Record<string, { content?: string; raw_url?: string }>;
	updated_at: string;
}

export async function findOrCreateSyncGist(token: string, knownGistId: string | null): Promise<GitHubGist> {
	if (knownGistId) {
		try {
			const res = await ghFetch(`/gists/${knownGistId}`, token);
			return (await res.json()) as GitHubGist;
		} catch {
			// Fall back to searching user's gists
		}
	}

	const listRes = await ghFetch('/gists?per_page=100', token);
	const gists = (await listRes.json()) as GitHubGist[];
	const existing = gists.find((g) => Boolean(g.files?.[GIST_FILENAME]));
	if (existing) {
		const fullRes = await ghFetch(`/gists/${existing.id}`, token);
		const full = (await fullRes.json()) as GitHubGist;
		saveGitHubGistId(full.id);
		return full;
	}

	const snapshot = await exportWorkspaceSnapshot();
	const createRes = await ghFetch('/gists', token, {
		method: 'POST',
		body: JSON.stringify({
			description: 'os.pawel.in — Personal Notes, FSRS Cards & Progress Sync',
			public: false,
			files: {
				[GIST_FILENAME]: {
					content: JSON.stringify(snapshot, null, 2)
				}
			}
		})
	});
	const created = (await createRes.json()) as GitHubGist;
	saveGitHubGistId(created.id);
	return created;
}

export async function syncWithGitHubGist(token: string, knownGistId: string | null): Promise<{
	gistId: string;
	counts: { notes: number; cards: number; revlogs: number };
}> {
	const gist = await findOrCreateSyncGist(token, knownGistId);
	const file = gist.files?.[GIST_FILENAME];
	let remoteContent = file?.content;

	if (!remoteContent && file?.raw_url) {
		const rawRes = await fetch(file.raw_url);
		if (rawRes.ok) remoteContent = await rawRes.text();
	}

	let counts = { notes: 0, cards: 0, revlogs: 0 };
	if (remoteContent) {
		try {
			const parsed = JSON.parse(remoteContent) as WorkspaceSnapshot;
			if (isValidSnapshot(parsed)) {
				counts = await mergeWorkspaceSnapshot(parsed, 'merge');
			}
		} catch {
			// Ignore unparseable remote file and overwrite with clean local snapshot
		}
	}

	const mergedSnapshot = await exportWorkspaceSnapshot();
	await ghFetch(`/gists/${gist.id}`, token, {
		method: 'PATCH',
		body: JSON.stringify({
			files: {
				[GIST_FILENAME]: {
					content: JSON.stringify(mergedSnapshot, null, 2)
				}
			}
		})
	});

	counts = {
		notes: mergedSnapshot.notes.length,
		cards: mergedSnapshot.cards.length,
		revlogs: mergedSnapshot.revlogs.length
	};

	return { gistId: gist.id, counts };
}
