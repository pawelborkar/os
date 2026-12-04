import { studyStore } from '$lib/stores/study.svelte';
import {
	fetchAuthSession,
	getD1LastSyncAt,
	getD1SyncSeq,
	hasPendingD1Changes,
	logoutD1Session,
	markKvChanged,
	signInWithGitHubToken,
	SyncAuthError,
	syncWithD1,
	type SyncUser
} from '$lib/sync/d1Sync';
import {
	clearGitHubAuth,
	completeGitHubOAuthCallback,
	consumeOAuthToast,
	getGitHubOAuthConfig,
	loadGitHubAuth,
	saveOAuthToast,
	startGitHubOAuth
} from '$lib/sync/githubGist';

const DEBOUNCE_SYNC_MS = 1_500;
const FOCUS_PULL_COOLDOWN_MS = 4_000;

class SyncStore {
	user = $state<SyncUser | null>(null);
	serverSeq = $state(0);
	lastSyncedAt = $state<number | null>(null);
	syncing = $state(false);
	statusMessage = $state('');
	toastMessage = $state<string | null>(null);
	toastError = $state(false);
	revision = $state(0);

	private initialized = false;
	private dirty = false;
	private lastFocusPullAt = 0;
	private debounceTimer: ReturnType<typeof setTimeout> | null = null;
	private toastTimer: ReturnType<typeof setTimeout> | null = null;
	private inFlightPromise: Promise<{
		serverSeq: number;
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

	private emitRestoredEvent(): void {
		if (typeof window === 'undefined') return;
		window.dispatchEvent(new CustomEvent('os:sync-restored'));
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
				this.serverSeq = callbackResult.serverSeq;
				this.lastSyncedAt = getD1LastSyncAt();
				await studyStore.reload();
				this.revision += 1;
				this.emitRestoredEvent();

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

		let session = await fetchAuthSession();

		// Seamless upgrade for browsers that previously held a GitHub token in localStorage
		if (!session.authenticated) {
			const legacyToken = loadGitHubAuth().token;
			if (legacyToken) {
				try {
					const upgraded = await signInWithGitHubToken(legacyToken);
					clearGitHubAuth();
					session = {
						authenticated: true,
						user: upgraded.user,
						syncSeq: upgraded.syncSeq
					};
				} catch {
					// Ignore if legacy token is invalid/revoked
				}
			}
		}

		if (!session.authenticated || !session.user) {
			this.user = null;
			return;
		}

		this.user = session.user;
		this.lastSyncedAt = getD1LastSyncAt();
		const localSeq = getD1SyncSeq();
		this.serverSeq = Math.max(localSeq, session.syncSeq);

		const needsSync =
			localSeq === 0 || session.syncSeq > localSeq || hasPendingD1Changes();
		if (needsSync && navigator.onLine !== false) {
			this.lastFocusPullAt = Date.now();
			await this.syncNow('merge', { quiet: true });
		}
	}

	startOAuth(clientIdOverride?: string): void {
		startGitHubOAuth(clientIdOverride);
	}

	async connectWithToken(rawToken: string): Promise<void> {
		const trimmed = rawToken.trim();
		if (!trimmed) {
			this.statusMessage = 'Paste a GitHub Personal Access Token to verify your account.';
			return;
		}
		this.syncing = true;
		this.statusMessage = 'Verifying GitHub account…';
		try {
			const res = await signInWithGitHubToken(trimmed);
			clearGitHubAuth();
			this.user = res.user;
			this.serverSeq = Math.max(getD1SyncSeq(), res.syncSeq);
			this.statusMessage = `Signed in as @${res.user.login}. Syncing…`;
			await this.runSyncInternal('merge', false);
		} catch (err) {
			this.statusMessage = err instanceof Error ? err.message : 'GitHub auth failed.';
		} finally {
			this.syncing = false;
		}
	}

	async ensureUserLoaded(): Promise<void> {
		this.lastSyncedAt = getD1LastSyncAt();
		this.serverSeq = getD1SyncSeq();
		if (this.user) return;
		const session = await fetchAuthSession();
		if (session.authenticated && session.user) {
			this.user = session.user;
			this.serverSeq = Math.max(this.serverSeq, session.syncSeq);
		}
	}

	markChecklistChanged(storageKey: string): void {
		if (typeof window === 'undefined') return;
		markKvChanged(storageKey);
		this.scheduleSync();
	}

	scheduleSync(): void {
		if (typeof window === 'undefined' || !this.user) return;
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
		if ((!this.dirty && !hasPendingD1Changes()) || typeof window === 'undefined') return;
		if (!this.user || navigator.onLine === false) return;
		void this.syncNow('merge', { quiet: true });
	}

	pullOnFocus(): void {
		if (typeof window === 'undefined' || !this.user || navigator.onLine === false) return;
		if (this.syncing || this.inFlightPromise) return;
		const now = Date.now();
		if (now - this.lastFocusPullAt < FOCUS_PULL_COOLDOWN_MS) return;
		this.lastFocusPullAt = now;
		void this.syncNow('merge', { quiet: true });
	}

	async syncNow(
		mode: 'merge' | 'push' | 'pull' = 'merge',
		options: { quiet?: boolean } = {}
	): Promise<{
		serverSeq: number;
		counts: { notes: number; cards: number; revlogs: number };
	} | null> {
		if (this.inFlightPromise) {
			if (options.quiet) return this.inFlightPromise;
			await this.inFlightPromise;
		}

		if (!this.user) {
			const session = await fetchAuthSession();
			if (session.authenticated && session.user) {
				this.user = session.user;
			} else {
				if (!options.quiet) this.statusMessage = 'Sign in with GitHub first.';
				return null;
			}
		}

		if (this.debounceTimer) {
			clearTimeout(this.debounceTimer);
			this.debounceTimer = null;
		}

		this.syncing = true;
		if (!options.quiet) {
			this.statusMessage =
				mode === 'push'
					? 'Overwriting cloud data from this device…'
					: mode === 'pull'
						? 'Restoring this device from cloud…'
						: 'Syncing with Cloudflare D1…';
		}

		this.inFlightPromise = this.runSyncInternal(mode, Boolean(options.quiet)).finally(() => {
			this.syncing = false;
			this.inFlightPromise = null;
		});

		return this.inFlightPromise;
	}

	private async runSyncInternal(
		mode: 'merge' | 'push' | 'pull',
		quiet: boolean
	): Promise<{
		serverSeq: number;
		counts: { notes: number; cards: number; revlogs: number };
	} | null> {
		try {
			const res = await syncWithD1({ mode });
			this.serverSeq = res.serverSeq;
			this.lastSyncedAt = res.syncedAt;
			this.dirty = false;
			if (res.changed || mode === 'pull') {
				await studyStore.reload();
				this.revision += 1;
				this.emitRestoredEvent();
			}
			if (!quiet) {
				const verb = mode === 'push' ? 'Pushed' : mode === 'pull' ? 'Restored' : 'Synced';
				this.statusMessage = `${verb} (${res.counts.notes} notes, ${res.counts.cards} FSRS cards).`;
			}
			return { serverSeq: res.serverSeq, counts: res.counts };
		} catch (err) {
			if (err instanceof SyncAuthError) {
				await this.disconnect(err.message);
				this.showToast(err.message, true);
			} else if (!quiet) {
				this.statusMessage = err instanceof Error ? err.message : 'Sync failed.';
			}
			return null;
		}
	}

	async disconnect(message = 'Signed out of cloud sync.'): Promise<void> {
		if (this.debounceTimer) {
			clearTimeout(this.debounceTimer);
			this.debounceTimer = null;
		}
		this.dirty = false;
		clearGitHubAuth();
		await logoutD1Session();
		this.user = null;
		this.serverSeq = 0;
		this.lastSyncedAt = null;
		this.statusMessage = message;
	}
}

export const syncStore = new SyncStore();
