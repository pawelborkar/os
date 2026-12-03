import { studyStore } from '$lib/stores/study.svelte';
import {
	clearGitHubAuth,
	completeGitHubOAuthCallback,
	consumeOAuthToast,
	getGitHubOAuthConfig,
	GitHubAuthError,
	loadGitHubAuth,
	saveGitHubToken,
	saveOAuthToast,
	startGitHubOAuth,
	syncWithGitHubGist,
	verifyGitHubUser,
	type GistSyncMode,
	type GitHubUser
} from '$lib/sync/githubGist';

const AUTO_SYNC_INTERVAL_MS = 2 * 60 * 1000;
const DEBOUNCE_SYNC_MS = 15 * 1000;

class SyncStore {
	user = $state<GitHubUser | null>(null);
	gistId = $state<string | null>(null);
	lastSyncedAt = $state<number | null>(null);
	syncing = $state(false);
	statusMessage = $state('');
	toastMessage = $state<string | null>(null);
	toastError = $state(false);
	revision = $state(0);

	private initialized = false;
	private dirty = false;
	private debounceTimer: ReturnType<typeof setTimeout> | null = null;
	private toastTimer: ReturnType<typeof setTimeout> | null = null;
	private inFlightPromise: Promise<{
		gistId: string;
		counts: { notes: number; cards: number; revlogs: number };
	} | null> | null = null;

	get oauthConfigured(): boolean {
		return Boolean(getGitHubOAuthConfig().clientId);
	}

	private showToast(message: string, isError = false): void {
		this.toastMessage = message;
		this.toastError = isError;
		if (this.toastTimer) clearTimeout(this.toastTimer);
		this.toastTimer = setTimeout(() => {
			this.toastMessage = null;
			this.toastError = false;
		}, 6000);
	}

	dismissToast(): void {
		if (this.toastTimer) clearTimeout(this.toastTimer);
		this.toastMessage = null;
		this.toastError = false;
	}

	async init(): Promise<void> {
		if (typeof window === 'undefined' || this.initialized) return;
		this.initialized = true;

		studyStore.onMutation(() => this.scheduleSync());

		const pendingToast = consumeOAuthToast();
		if (pendingToast) {
			this.showToast(pendingToast, pendingToast.startsWith('GitHub sign-in error:'));
		}

		const callbackResult = await completeGitHubOAuthCallback();
		if (callbackResult) {
			const currentRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
			if (callbackResult.status === 'success') {
				this.user = callbackResult.user;
				this.gistId = callbackResult.gistId;
				this.lastSyncedAt = loadGitHubAuth().lastSyncedAt;
				await studyStore.reload();
				this.revision += 1;

				const msg = `Signed in as @${callbackResult.user.login} · Synced ${callbackResult.counts.notes} notes & ${callbackResult.counts.cards} FSRS cards.`;
				this.statusMessage = msg;
				if (callbackResult.returnTo !== currentRelative) {
					saveOAuthToast(msg);
					window.location.replace(callbackResult.returnTo);
					return;
				}
				this.showToast(msg, false);
				return;
			}

			const errMsg = `GitHub sign-in error: ${callbackResult.message}`;
			this.statusMessage = callbackResult.message;
			if (callbackResult.returnTo !== currentRelative) {
				saveOAuthToast(errMsg);
				window.location.replace(callbackResult.returnTo);
				return;
			}
			this.showToast(callbackResult.message, true);
			return;
		}

		const auth = loadGitHubAuth();
		this.gistId = auth.gistId;
		this.lastSyncedAt = auth.lastSyncedAt;
		if (!auth.token) return;

		try {
			this.user = await verifyGitHubUser(auth.token);
		} catch (err) {
			if (err instanceof GitHubAuthError) {
				this.disconnect(err.message);
			}
			return;
		}

		const stale = !auth.lastSyncedAt || Date.now() - auth.lastSyncedAt > AUTO_SYNC_INTERVAL_MS;
		if (stale && navigator.onLine !== false) {
			await this.syncNow('merge', { quiet: true });
		}
	}

	startOAuth(clientIdOverride?: string): void {
		startGitHubOAuth(clientIdOverride);
	}

	async connectWithToken(rawToken: string): Promise<void> {
		const trimmed = rawToken.trim();
		if (!trimmed) {
			this.statusMessage = 'Paste a GitHub Fine-Grained PAT with Gist read/write permission.';
			return;
		}
		this.syncing = true;
		this.statusMessage = 'Verifying GitHub account…';
		try {
			const user = await verifyGitHubUser(trimmed);
			saveGitHubToken(trimmed);
			this.user = user;
			this.statusMessage = `Signed in as @${user.login}. Syncing private Gist…`;
			await this.runSyncInternal(trimmed, loadGitHubAuth().gistId, 'merge', false);
		} catch (err) {
			this.statusMessage = err instanceof Error ? err.message : 'GitHub auth failed.';
		} finally {
			this.syncing = false;
		}
	}

	async ensureUserLoaded(): Promise<void> {
		const auth = loadGitHubAuth();
		this.gistId = auth.gistId;
		this.lastSyncedAt = auth.lastSyncedAt;
		if (!auth.token || this.user) return;
		try {
			this.user = await verifyGitHubUser(auth.token);
		} catch (err) {
			if (err instanceof GitHubAuthError) {
				this.disconnect(err.message);
			}
		}
	}

	scheduleSync(): void {
		if (typeof window === 'undefined') return;
		if (!loadGitHubAuth().token) return;
		this.dirty = true;
		if (this.debounceTimer) clearTimeout(this.debounceTimer);
		this.debounceTimer = setTimeout(() => {
			this.debounceTimer = null;
			if (navigator.onLine !== false) {
				void this.syncNow('merge', { quiet: true });
			}
		}, DEBOUNCE_SYNC_MS);
	}

	flushIfDirty(): void {
		if (!this.dirty || typeof window === 'undefined') return;
		if (!loadGitHubAuth().token || navigator.onLine === false) return;
		void this.syncNow('merge', { quiet: true });
	}

	async syncNow(
		mode: GistSyncMode = 'merge',
		options: { quiet?: boolean } = {}
	): Promise<{
		gistId: string;
		counts: { notes: number; cards: number; revlogs: number };
	} | null> {
		if (this.inFlightPromise) {
			if (options.quiet) return this.inFlightPromise;
			await this.inFlightPromise;
		}

		const auth = loadGitHubAuth();
		if (!auth.token) {
			if (!options.quiet) this.statusMessage = 'Connect GitHub first.';
			return null;
		}

		if (this.debounceTimer) {
			clearTimeout(this.debounceTimer);
			this.debounceTimer = null;
		}

		this.syncing = true;
		if (!options.quiet) {
			this.statusMessage =
				mode === 'push'
					? 'Overwriting remote Gist with local data…'
					: mode === 'pull'
						? 'Restoring local data from GitHub Gist…'
						: 'Syncing with private GitHub Gist…';
		}

		this.inFlightPromise = this.runSyncInternal(auth.token, auth.gistId, mode, Boolean(options.quiet)).finally(() => {
			this.syncing = false;
			this.inFlightPromise = null;
		});

		return this.inFlightPromise;
	}

	private async runSyncInternal(
		token: string,
		knownGistId: string | null,
		mode: GistSyncMode,
		quiet: boolean
	): Promise<{
		gistId: string;
		counts: { notes: number; cards: number; revlogs: number };
	} | null> {
		try {
			const res = await syncWithGitHubGist(token, knownGistId, {
				mode,
				preferLatest: !quiet
			});
			this.gistId = res.gistId;
			this.lastSyncedAt = res.syncedAt;
			this.dirty = false;
			await studyStore.reload();
			this.revision += 1;
			if (!quiet) {
				const verb = mode === 'push' ? 'Pushed' : mode === 'pull' ? 'Restored' : 'Synced';
				this.statusMessage = `${verb} Gist (${res.counts.notes} notes, ${res.counts.cards} FSRS cards).`;
			}
			return { gistId: res.gistId, counts: res.counts };
		} catch (err) {
			if (err instanceof GitHubAuthError) {
				this.disconnect(err.message);
				this.showToast(err.message, true);
			} else if (!quiet) {
				this.statusMessage = err instanceof Error ? err.message : 'Gist sync failed.';
			}
			return null;
		}
	}

	disconnect(message = 'Disconnected GitHub Gist sync.'): void {
		if (this.debounceTimer) {
			clearTimeout(this.debounceTimer);
			this.debounceTimer = null;
		}
		this.dirty = false;
		clearGitHubAuth();
		this.user = null;
		this.gistId = null;
		this.lastSyncedAt = null;
		this.statusMessage = message;
	}
}

export const syncStore = new SyncStore();
