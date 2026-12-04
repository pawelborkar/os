<script lang="ts">
	import {
		buildAnkiTsvExport,
		buildNotesMarkdownExport,
		exportWorkspaceSnapshot,
		isValidSnapshot,
		mergeWorkspaceSnapshot
	} from '$lib/sync/backup';
	import type { OAuthProvider } from '$lib/sync/d1Sync';
	import { studyStore } from '$lib/stores/study.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
		onRestored?: () => void;
	}

	let { open, onClose, onRestored }: Props = $props();

	let dialogEl: HTMLDialogElement | undefined = $state();
	let tokenInput = $state('');
	let localMsg = $state('');
	let localIsError = $state(false);
	let importMode = $state<'merge' | 'replace'>('merge');
	let pressedOutside = false;
	let seenRevision = syncStore.revision;
	let isClosing = false;
	let supportsDisplayTransition: boolean | undefined;

	$effect(() => {
		const rev = syncStore.revision;
		if (rev > seenRevision) {
			seenRevision = rev;
			onRestored?.();
		}
	});

	$effect(() => {
		if (!dialogEl) return;
		if (open && !dialogEl.open) {
			isClosing = false;
			dialogEl.removeAttribute('data-closing');
			void studyStore.ensureLoaded();
			void syncStore.ensureUserLoaded();
			dialogEl.showModal();
		} else if (!open && dialogEl.open && !isClosing) {
			void closeWithAnimation();
		}
	});

	function canTransitionDisplay(): boolean {
		if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
		if (
			typeof window === 'undefined' ||
			!window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
			!document.body
		) {
			return false;
		}
		const probe = document.createElement('div');
		probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
		document.body.appendChild(probe);
		getComputedStyle(probe).display;
		probe.style.display = 'none';
		supportsDisplayTransition = getComputedStyle(probe).display === 'block';
		probe.remove();
		return supportsDisplayTransition;
	}

	function supportsTopLayerExit(): boolean {
		if (typeof window === 'undefined') return false;
		return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
	}

	async function closeWithAnimation() {
		if (!dialogEl || !dialogEl.open || isClosing) return;
		isClosing = true;
		if (!supportsTopLayerExit()) {
			dialogEl.setAttribute('data-closing', '');
			const animations = dialogEl.getAnimations?.({ subtree: true }) ?? [];
			if (animations.length > 0) {
				await Promise.race([
					Promise.allSettled(animations.map((a) => a.finished)),
					new Promise((r) => setTimeout(r, 350))
				]);
			}
			dialogEl.removeAttribute('data-closing');
		}
		if (dialogEl.open) {
			dialogEl.close();
		}
		isClosing = false;
	}

	function handleCancelEvent(e: Event) {
		e.preventDefault();
		void closeWithAnimation();
	}

	function handleCloseEvent() {
		isClosing = false;
		if (dialogEl) {
			dialogEl.removeAttribute('data-closing');
			dialogEl.returnValue = '';
		}
		onClose();
	}

	function isOutsideDialog(e: PointerEvent, el: HTMLDialogElement): boolean {
		const r = el.getBoundingClientRect();
		return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
	}

	function handlePointerDown(e: PointerEvent) {
		if (!dialogEl || 'closedBy' in HTMLDialogElement.prototype) return;
		pressedOutside = isOutsideDialog(e, dialogEl);
	}

	function handlePointerUp(e: PointerEvent) {
		if (!dialogEl || 'closedBy' in HTMLDialogElement.prototype) return;
		if (pressedOutside && isOutsideDialog(e, dialogEl)) {
			void closeWithAnimation();
		}
		pressedOutside = false;
	}

	function formatSyncTime(ts: number | null): string {
		if (!ts) return 'Not synced yet';
		const diffSec = Math.round((Date.now() - ts) / 1000);
		if (diffSec < 45) return 'Just now';
		if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
		try {
			return new Intl.DateTimeFormat(undefined, {
				month: 'short',
				day: 'numeric',
				hour: 'numeric',
				minute: '2-digit'
			}).format(new Date(ts));
		} catch {
			return new Date(ts).toLocaleString();
		}
	}

	function triggerDownload(filename: string, content: string, mime: string) {
		const blob = new Blob([content], { type: mime });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		document.body.append(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	async function exportJson() {
		const snap = await exportWorkspaceSnapshot();
		triggerDownload(
			`os-pawel-backup-${new Date().toISOString().slice(0, 10)}.json`,
			JSON.stringify(snap, null, 2),
			'application/json;charset=utf-8'
		);
		localIsError = false;
		localMsg = `Exported ${snap.notes.length} notes and ${snap.cards.length} FSRS cards.`;
	}

	async function exportNotesMd() {
		await studyStore.ensureLoaded();
		const md = buildNotesMarkdownExport([...studyStore.notesByKey.values()]);
		triggerDownload('os-pawel-notes.md', md, 'text/markdown;charset=utf-8');
		localIsError = false;
		localMsg = 'Exported Markdown notebook.';
	}

	async function exportAnkiTsv() {
		await studyStore.ensureLoaded();
		const tsv = buildAnkiTsvExport([...studyStore.cardsByKey.values()], studyStore.notesByKey);
		triggerDownload('os-pawel-anki-deck.tsv', tsv, 'text/tab-separated-values;charset=utf-8');
		localIsError = false;
		localMsg = `Exported ${studyStore.cardsByKey.size} cards to Anki TSV.`;
	}

	async function handleFileImport(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		try {
			const parsed = JSON.parse(await file.text());
			if (!isValidSnapshot(parsed)) {
				localIsError = true;
				localMsg = 'Invalid backup file (expected version 2 workspace JSON).';
				return;
			}
			const res = await mergeWorkspaceSnapshot(parsed, importMode);
			await studyStore.reload();
			onRestored?.();
			localIsError = false;
			localMsg = `Restored ${res.notes} notes, ${res.cards} FSRS cards, and ${res.revlogs} review logs.`;
		} catch (err) {
			localIsError = true;
			localMsg = err instanceof Error ? err.message : 'Failed to import JSON.';
		} finally {
			input.value = '';
		}
	}

	function handleOAuthLogin(provider: OAuthProvider) {
		localMsg = '';
		localIsError = false;
		try {
			syncStore.startOAuth(provider);
		} catch (err) {
			localIsError = true;
			localMsg = err instanceof Error ? err.message : 'Unable to start sign-in.';
		}
	}

	function userInitial(login: string, name?: string): string {
		const raw = (name || login || '?').trim();
		return raw.charAt(0).toUpperCase() || '?';
	}

	async function connectToken() {
		localMsg = '';
		localIsError = false;
		await syncStore.connectWithToken(tokenInput);
		if (syncStore.user) {
			tokenInput = '';
		}
	}

	async function runSync(mode: 'merge' | 'push' | 'pull') {
		localMsg = '';
		localIsError = false;
		await syncStore.syncNow(mode);
	}

	async function signOutGitHub() {
		localMsg = '';
		localIsError = false;
		tokenInput = '';
		await syncStore.disconnect();
	}

	const feedbackMsg = $derived(localMsg || syncStore.statusMessage);
</script>

<dialog
	bind:this={dialogEl}
	class="os-dialog os-apple-sheet"
	closedby="any"
	aria-labelledby="os-backup-dialog-title"
	oncancel={handleCancelEvent}
	onclose={handleCloseEvent}
	onpointerdown={handlePointerDown}
	onpointerup={handlePointerUp}
>
	<header class="ap-sheet-header">
		<div class="ap-sheet-title-wrap">
			<span class="ap-sheet-icon" aria-hidden="true">
				<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
				</svg>
			</span>
			<div>
				<h1 id="os-backup-dialog-title">Sync &amp; Backup</h1>
				<p class="ap-sheet-subtitle">On-device IndexedDB with Cloudflare D1 live delta sync</p>
			</div>
		</div>
		<button
			type="button"
			class="ap-close-btn"
			aria-label="Close dialog"
			onclick={() => closeWithAnimation()}
		>
			<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
				<path d="M18 6 6 18M6 6l12 12" />
			</svg>
		</button>
	</header>

	<div class="ap-sheet-body">
		<!-- Cloud Sync Card -->
		<section class="ap-card" aria-label="Cloudflare D1 Sync">
			{#if syncStore.user}
				<div class="ap-account-row">
					<div class="ap-account-id">
						<div class="ap-avatar-wrap">
							{#if syncStore.user.avatar_url}
								<img
									src={syncStore.user.avatar_url}
									alt=""
									width="44"
									height="44"
									class="ap-avatar"
									referrerpolicy="no-referrer"
								/>
							{:else}
								<span class="ap-avatar ap-avatar--fallback" aria-hidden="true">
									{userInitial(syncStore.user.login, syncStore.user.name)}
								</span>
							{/if}
							<span
								class="ap-status-dot"
								class:ap-status-dot--busy={syncStore.syncing}
								aria-hidden="true"
							></span>
						</div>
						<div class="ap-account-meta">
							<div class="ap-account-name">
								{syncStore.user.name || (syncStore.user.provider === 'google' ? syncStore.user.login : `@${syncStore.user.login}`)}
							</div>
							<div class="ap-account-sub">
								<span class="ap-provider-pill">
									{syncStore.user.provider === 'google' ? 'Google' : 'GitHub'}
								</span>
								<span aria-hidden="true">·</span>
								<span>{syncStore.syncing ? 'Syncing…' : `Synced ${formatSyncTime(syncStore.lastSyncedAt)}`}</span>
								{#if syncStore.serverSeq > 0}
									<span aria-hidden="true">·</span>
									<span class="ap-gist-link">Rev #{syncStore.serverSeq}</span>
								{/if}
							</div>
						</div>
					</div>

					<div class="ap-account-actions">
						<button
							type="button"
							class="ap-btn ap-btn--primary"
							disabled={syncStore.syncing}
							onclick={() => runSync('merge')}
						>
							<svg
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2.2"
								stroke-linecap="round"
								stroke-linejoin="round"
								class:ap-spin={syncStore.syncing}
								aria-hidden="true"
							>
								<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
								<path d="M3 3v5h5" />
								<path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
								<path d="M16 16h5v5" />
							</svg>
							<span>{syncStore.syncing ? 'Syncing' : 'Sync Now'}</span>
						</button>
						<button
							type="button"
							class="ap-btn ap-btn--ghost"
							disabled={syncStore.syncing}
							onclick={signOutGitHub}
						>
							Sign Out
						</button>
					</div>
				</div>

				<details class="ap-disclosure">
					<summary class="ap-disclosure-summary">
						<span>Device Sync Overrides</span>
						<svg class="ap-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="m9 18 6-6-6-6" />
						</svg>
					</summary>
					<div class="ap-disclosure-body">
						<div class="ap-override-row">
							<div>
								<div class="ap-row-title">Overwrite Cloud from This Device</div>
								<div class="ap-row-sub">Replaces your Cloudflare D1 data with this device</div>
							</div>
							<button
								type="button"
								class="ap-btn ap-btn--subtle"
								disabled={syncStore.syncing}
								onclick={() => runSync('push')}
							>
								Push Local
							</button>
						</div>
						<div class="ap-override-row">
							<div>
								<div class="ap-row-title">Replace This Device from Cloud</div>
								<div class="ap-row-sub">Discards local edits and restores from Cloudflare D1</div>
							</div>
							<button
								type="button"
								class="ap-btn ap-btn--subtle"
								disabled={syncStore.syncing}
								onclick={() => runSync('pull')}
							>
								Pull Cloud
							</button>
						</div>
					</div>
				</details>
			{:else}
				<div class="ap-signin-hero">
					<div class="ap-signin-badge" aria-hidden="true">
						<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
						</svg>
					</div>
					<h2>Cloudflare D1 Sync</h2>
					<p>
						Sign in with Google or GitHub to sync notes, FSRS cards, review history, and checklist progress across devices via Cloudflare D1.
					</p>

					{#if syncStore.hasAnyOAuthProvider}
						<div class="ap-oauth-buttons">
							{#if syncStore.providers.google}
								<button
									type="button"
									class="ap-btn ap-btn--google ap-btn--full"
									disabled={syncStore.syncing}
									onclick={() => handleOAuthLogin('google')}
								>
									<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
										<path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.39 3.62v3.01h3.87c2.26-2.08 3.58-5.15 3.58-8.84Z"/>
										<path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.87-3.01c-1.07.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.27v3.11A12 12 0 0 0 12 24Z"/>
										<path fill="#FBBC05" d="M5.27 14.27A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.37-2.27V6.62H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.38l4-3.11Z"/>
										<path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.27 6.62l4 3.11C6.22 6.88 8.87 4.77 12 4.77Z"/>
									</svg>
									<span>Continue with Google</span>
								</button>
							{/if}
							{#if syncStore.providers.github}
								<button
									type="button"
									class="ap-btn ap-btn--primary ap-btn--full"
									disabled={syncStore.syncing}
									onclick={() => handleOAuthLogin('github')}
								>
									<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
										<path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.4-5.25 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
									</svg>
									<span>Continue with GitHub</span>
								</button>
							{/if}
						</div>
					{:else}
						<p class="ap-hint">
							Configure <code>GOOGLE_CLIENT_ID</code>/<code>SECRET</code> or <code>GITHUB_CLIENT_ID</code>/<code>SECRET</code> on Cloudflare Pages for 1-click OAuth, or connect with a GitHub Token below.
						</p>
					{/if}
				</div>

				<details class="ap-disclosure" open={!syncStore.hasAnyOAuthProvider}>
					<summary class="ap-disclosure-summary">
						<span>{syncStore.hasAnyOAuthProvider ? 'Or sign in with a GitHub Token (PAT)' : 'Connect with GitHub Personal Access Token'}</span>
						<svg class="ap-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="m9 18 6-6-6-6" />
						</svg>
					</summary>
					<div class="ap-disclosure-body">
						<div class="ap-token-row">
							<label for="os-gh-token" class="ap-sr-only">GitHub Personal Access Token</label>
							<input
								id="os-gh-token"
								type="password"
								class="ap-input"
								bind:value={tokenInput}
								placeholder="github_pat_... or ghp_..."
								autocomplete="off"
							/>
							<button
								type="button"
								class="ap-btn ap-btn--subtle"
								disabled={syncStore.syncing}
								onclick={connectToken}
							>
								Connect
							</button>
						</div>
					</div>
				</details>
			{/if}
		</section>

		<!-- Local Storage Summary Strip -->
		<section class="ap-stats-strip" aria-label="Local Storage Summary">
			<div class="ap-stat">
				<span class="ap-stat-val">{studyStore.noteCount}</span>
				<span class="ap-stat-label">Notes</span>
			</div>
			<div class="ap-stat-divider" aria-hidden="true"></div>
			<div class="ap-stat">
				<span class="ap-stat-val">{studyStore.cardsByKey.size}</span>
				<span class="ap-stat-label">FSRS Cards</span>
			</div>
			<div class="ap-stat-divider" aria-hidden="true"></div>
			<div class="ap-stat">
				<span class="ap-stat-val">{studyStore.dueCount}</span>
				<span class="ap-stat-label">Due Now</span>
			</div>
		</section>

		<!-- Grouped Export & Restore List -->
		<section class="ap-group" aria-label="Exports and Restore">
			<div class="ap-group-header">Files &amp; Portability</div>

			<div class="ap-list">
				<div class="ap-list-row">
					<div class="ap-list-lead">
						<span class="ap-row-icon ap-row-icon--blue" aria-hidden="true">
							<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
								<polyline points="14 2 14 8 20 8" />
							</svg>
						</span>
						<div>
							<div class="ap-row-title">Full Workspace Backup</div>
							<div class="ap-row-sub">Complete snapshot (.json)</div>
						</div>
					</div>
					<button type="button" class="ap-btn ap-btn--subtle" onclick={exportJson}>
						Export
					</button>
				</div>

				<div class="ap-list-row">
					<div class="ap-list-lead">
						<span class="ap-row-icon ap-row-icon--purple" aria-hidden="true">
							<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
							</svg>
						</span>
						<div>
							<div class="ap-row-title">Markdown Notebook</div>
							<div class="ap-row-sub">Readable notes grouped by topic (.md)</div>
						</div>
					</div>
					<button type="button" class="ap-btn ap-btn--subtle" onclick={exportNotesMd}>
						Export
					</button>
				</div>

				<div class="ap-list-row">
					<div class="ap-list-lead">
						<span class="ap-row-icon ap-row-icon--green" aria-hidden="true">
							<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<rect width="18" height="14" x="3" y="5" rx="2" />
								<path d="M7 10h10M7 14h6" />
							</svg>
						</span>
						<div>
							<div class="ap-row-title">Anki Flashcard Deck</div>
							<div class="ap-row-sub">Cards + your notes (.tsv)</div>
						</div>
					</div>
					<button type="button" class="ap-btn ap-btn--subtle" onclick={exportAnkiTsv}>
						Export
					</button>
				</div>

				<div class="ap-list-row ap-list-row--restore">
					<div class="ap-list-lead">
						<span class="ap-row-icon ap-row-icon--amber" aria-hidden="true">
							<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
								<polyline points="17 8 12 3 7 8" />
								<line x1="12" x2="12" y1="3" y2="15" />
							</svg>
						</span>
						<div>
							<div class="ap-row-title">Restore from Backup</div>
							<div class="ap-row-sub">Import a saved .json file</div>
						</div>
					</div>

					<div class="ap-restore-controls">
						<div class="ap-segmented" role="group" aria-label="Import mode">
							<button
								type="button"
								class="ap-seg-btn"
								class:is-active={importMode === 'merge'}
								aria-pressed={importMode === 'merge'}
								onclick={() => (importMode = 'merge')}
							>
								Merge
							</button>
							<button
								type="button"
								class="ap-seg-btn"
								class:is-active={importMode === 'replace'}
								aria-pressed={importMode === 'replace'}
								onclick={() => (importMode = 'replace')}
							>
								Replace
							</button>
						</div>

						<label class="ap-btn ap-btn--subtle ap-file-label">
							<span>Choose…</span>
							<input type="file" accept="application/json,.json" hidden onchange={handleFileImport} />
						</label>
					</div>
				</div>
			</div>
		</section>

		{#if feedbackMsg}
			<div
				class="ap-feedback"
				class:ap-feedback--error={localIsError}
				role="status"
				aria-live="polite"
			>
				{feedbackMsg}
			</div>
		{/if}
	</div>
</dialog>

<style>
	dialog.os-apple-sheet {
		width: min(35rem, calc(100vw - 1.5rem));
		max-height: min(88dvh, 46rem);
		border-radius: 22px;
		border: 1px solid rgba(255, 255, 255, 0.14);
		background: linear-gradient(180deg, rgba(34, 37, 48, 0.92), rgba(20, 22, 30, 0.94));
		backdrop-filter: blur(28px) saturate(1.4);
		-webkit-backdrop-filter: blur(28px) saturate(1.4);
		box-shadow:
			0 32px 90px rgba(0, 0, 0, 0.72),
			0 0 0 0.5px rgba(255, 255, 255, 0.08) inset;
		color: #f5f5f7;
		opacity: 0;
		transition-property: opacity, transform, display, overlay;
		transition-duration: 0.24s;
		transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
		transition-behavior: allow-discrete;
	}

	@media (prefers-reduced-motion: no-preference) {
		dialog.os-apple-sheet {
			transform: scale(0.96) translateY(8px);
		}
	}

	dialog.os-apple-sheet[open]:where(:not([data-closing])) {
		opacity: 1;
	}

	dialog.os-apple-sheet[open]:where(:not([data-closing])) {
		@starting-style {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		dialog.os-apple-sheet[open]:where(:not([data-closing])) {
			transform: scale(1) translateY(0);
			@starting-style {
				transform: scale(0.96) translateY(8px);
			}
		}
	}

	dialog.os-apple-sheet::backdrop {
		background-color: rgba(4, 6, 12, 0);
		backdrop-filter: blur(0px);
		-webkit-backdrop-filter: blur(0px);
		transition-property: background-color, backdrop-filter, display, overlay;
		transition-duration: 0.24s;
		transition-timing-function: ease-out;
		transition-behavior: allow-discrete;
	}

	dialog.os-apple-sheet[open]:where(:not([data-closing]))::backdrop {
		background-color: rgba(4, 6, 12, 0.62);
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
		@starting-style {
			background-color: rgba(4, 6, 12, 0);
			backdrop-filter: blur(0px);
			-webkit-backdrop-filter: blur(0px);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		dialog.os-apple-sheet,
		dialog.os-apple-sheet::backdrop {
			transition-duration: 0.1s;
		}
	}

	.ap-sheet-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 1.1rem 1.25rem 0.95rem;
		border-bottom: 1px solid rgba(255, 255, 255, 0.08);
	}

	.ap-sheet-title-wrap {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
	}

	.ap-sheet-icon {
		width: 2.2rem;
		height: 2.2rem;
		border-radius: 10px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: linear-gradient(135deg, rgba(10, 132, 255, 0.28), rgba(94, 92, 230, 0.28));
		border: 1px solid rgba(100, 210, 255, 0.35);
		color: #64d2ff;
		flex: 0 0 auto;
	}

	.ap-sheet-header h1 {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 650;
		letter-spacing: -0.015em;
		line-height: 1.25;
	}

	.ap-sheet-subtitle {
		margin: 0.12rem 0 0;
		font-size: 0.76rem;
		color: rgba(235, 235, 245, 0.6);
	}

	.ap-close-btn {
		width: 2rem;
		height: 2rem;
		min-width: 2rem;
		min-height: 2rem;
		border-radius: 999px;
		border: 1px solid rgba(255, 255, 255, 0.12);
		background: rgba(255, 255, 255, 0.08);
		color: rgba(245, 245, 247, 0.85);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: background 0.15s ease, transform 0.12s ease;
	}

	.ap-close-btn:hover {
		background: rgba(255, 255, 255, 0.16);
	}

	.ap-close-btn:active {
		transform: scale(0.94);
	}

	.ap-sheet-body {
		padding: 1.1rem 1.25rem 1.25rem;
		overflow-y: auto;
		scrollbar-width: thin;
		scrollbar-color: rgba(255, 255, 255, 0.2) transparent;
		display: grid;
		gap: 0.95rem;
		flex: 1 1 auto;
	}

	.ap-card {
		border-radius: 16px;
		border: 1px solid rgba(255, 255, 255, 0.1);
		background: rgba(255, 255, 255, 0.045);
		padding: 1rem;
		display: grid;
		gap: 0.85rem;
	}

	.ap-account-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.85rem;
	}

	.ap-account-id {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
	}

	.ap-avatar-wrap {
		position: relative;
		width: 44px;
		height: 44px;
		flex: 0 0 auto;
	}

	.ap-avatar {
		width: 44px;
		height: 44px;
		border-radius: 999px;
		object-fit: cover;
		border: 1px solid rgba(255, 255, 255, 0.18);
	}

	.ap-avatar--fallback {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: linear-gradient(135deg, rgba(10, 132, 255, 0.32), rgba(94, 92, 230, 0.32));
		color: #ffffff;
		font-weight: 700;
		font-size: 1rem;
	}

	.ap-provider-pill {
		display: inline-flex;
		align-items: center;
		padding: 0.05rem 0.42rem;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.09);
		color: rgba(245, 245, 247, 0.88);
		font-size: 0.68rem;
		font-weight: 600;
	}

	.ap-oauth-buttons {
		width: 100%;
		display: grid;
		gap: 0.55rem;
		margin-top: 0.25rem;
	}

	.ap-btn--google {
		background: #ffffff;
		color: #1f2937;
		box-shadow: 0 4px 14px rgba(0, 0, 0, 0.24);
	}

	.ap-btn--google:hover:not(:disabled) {
		background: #f3f4f6;
	}

	.ap-status-dot {
		position: absolute;
		right: 0;
		bottom: 0;
		width: 11px;
		height: 11px;
		border-radius: 999px;
		background: #30d158;
		border: 2px solid #1b1d26;
	}

	.ap-status-dot--busy {
		background: #0a84ff;
		animation: ap-pulse 1.2s ease-in-out infinite;
	}

	@keyframes ap-pulse {
		0%, 100% { opacity: 1; }
		50% { opacity: 0.4; }
	}

	.ap-account-meta {
		min-width: 0;
	}

	.ap-account-name {
		font-size: 0.95rem;
		font-weight: 650;
		letter-spacing: -0.01em;
	}

	.ap-account-sub {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.38rem;
		font-size: 0.76rem;
		color: rgba(235, 235, 245, 0.64);
		margin-top: 0.15rem;
	}

	.ap-gist-link {
		color: #64d2ff;
		text-decoration: none;
		font-variant-numeric: tabular-nums;
	}

	.ap-gist-link:hover {
		text-decoration: underline;
	}

	.ap-account-actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.ap-signin-hero {
		display: grid;
		justify-items: center;
		text-align: center;
		gap: 0.5rem;
		padding: 0.35rem 0.25rem 0.15rem;
	}

	.ap-signin-badge {
		width: 44px;
		height: 44px;
		border-radius: 12px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: rgba(255, 255, 255, 0.08);
		border: 1px solid rgba(255, 255, 255, 0.14);
		color: #ffffff;
	}

	.ap-signin-hero h2 {
		margin: 0.1rem 0 0;
		font-size: 1rem;
		font-weight: 650;
		letter-spacing: -0.01em;
	}

	.ap-signin-hero p {
		margin: 0;
		max-width: 28rem;
		font-size: 0.8rem;
		line-height: 1.45;
		color: rgba(235, 235, 245, 0.68);
	}

	.ap-hint {
		font-size: 0.75rem !important;
		color: rgba(235, 235, 245, 0.55) !important;
	}

	.ap-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.42rem;
		min-block-size: 2.15rem;
		padding: 0.4rem 0.85rem;
		border-radius: 999px;
		border: 1px solid transparent;
		font: inherit;
		font-size: 0.8rem;
		font-weight: 600;
		letter-spacing: -0.005em;
		cursor: pointer;
		transition: background 0.15s ease, border-color 0.15s ease, transform 0.12s ease, opacity 0.15s ease;
		white-space: nowrap;
	}

	.ap-btn:active:not(:disabled) {
		transform: scale(0.97);
	}

	.ap-btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.ap-btn--primary {
		background: #0a84ff;
		color: #ffffff;
		box-shadow: 0 4px 14px rgba(10, 132, 255, 0.35);
	}

	.ap-btn--primary:hover:not(:disabled) {
		background: #1a8eff;
	}

	.ap-btn--full {
		width: 100%;
		min-block-size: 2.5rem;
		margin-top: 0.25rem;
		font-size: 0.86rem;
	}

	.ap-btn--subtle {
		background: rgba(255, 255, 255, 0.09);
		border-color: rgba(255, 255, 255, 0.09);
		color: #f5f5f7;
	}

	.ap-btn--subtle:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.15);
	}

	.ap-btn--ghost {
		background: transparent;
		border-color: rgba(255, 255, 255, 0.12);
		color: rgba(235, 235, 245, 0.78);
	}

	.ap-btn--ghost:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.07);
		color: #ffffff;
	}

	.ap-spin {
		animation: ap-spin-anim 0.9s linear infinite;
	}

	@keyframes ap-spin-anim {
		to { transform: rotate(360deg); }
	}

	.ap-disclosure {
		border-top: 1px solid rgba(255, 255, 255, 0.08);
		padding-top: 0.7rem;
	}

	.ap-disclosure-summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: 0.78rem;
		font-weight: 550;
		color: rgba(235, 235, 245, 0.72);
		cursor: pointer;
		list-style: none;
		user-select: none;
	}

	.ap-disclosure-summary::-webkit-details-marker {
		display: none;
	}

	.ap-disclosure-summary:hover {
		color: #ffffff;
	}

	.ap-chevron {
		transition: transform 0.18s ease;
	}

	.ap-disclosure[open] .ap-chevron {
		transform: rotate(90deg);
	}

	.ap-disclosure-body {
		display: grid;
		gap: 0.6rem;
		margin-top: 0.7rem;
	}

	.ap-override-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.55rem 0.7rem;
		border-radius: 10px;
		background: rgba(0, 0, 0, 0.22);
		border: 1px solid rgba(255, 255, 255, 0.06);
	}

	.ap-token-row {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.ap-input {
		flex: 1 1 13rem;
		min-block-size: 2.2rem;
		padding: 0.4rem 0.75rem;
		border-radius: 10px;
		border: 1px solid rgba(255, 255, 255, 0.14);
		background: rgba(0, 0, 0, 0.34);
		color: #f5f5f7;
		font: inherit;
		font-size: 0.84rem;
	}

	.ap-input:focus-visible,
	.ap-btn:focus-visible,
	.ap-close-btn:focus-visible,
	.ap-seg-btn:focus-visible {
		outline: 2px solid #0a84ff;
		outline-offset: 2px;
	}

	.ap-stats-strip {
		display: grid;
		grid-template-columns: 1fr auto 1fr auto 1fr;
		align-items: center;
		border-radius: 14px;
		border: 1px solid rgba(255, 255, 255, 0.09);
		background: rgba(255, 255, 255, 0.035);
		padding: 0.65rem 0.5rem;
	}

	.ap-stat {
		display: grid;
		justify-items: center;
		gap: 0.1rem;
	}

	.ap-stat-val {
		font-size: 1.05rem;
		font-weight: 650;
		font-variant-numeric: tabular-nums;
		letter-spacing: -0.015em;
	}

	.ap-stat-label {
		font-size: 0.71rem;
		color: rgba(235, 235, 245, 0.58);
	}

	.ap-stat-divider {
		width: 1px;
		height: 1.75rem;
		background: rgba(255, 255, 255, 0.09);
	}

	.ap-group {
		display: grid;
		gap: 0.45rem;
	}

	.ap-group-header {
		padding-inline: 0.35rem;
		font-size: 0.72rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: rgba(235, 235, 245, 0.55);
	}

	.ap-list {
		border-radius: 16px;
		border: 1px solid rgba(255, 255, 255, 0.1);
		background: rgba(255, 255, 255, 0.04);
		overflow: hidden;
	}

	.ap-list-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.7rem 0.9rem;
	}

	.ap-list-row + .ap-list-row {
		border-top: 1px solid rgba(255, 255, 255, 0.07);
	}

	.ap-list-lead {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		min-width: 0;
	}

	.ap-row-icon {
		width: 1.9rem;
		height: 1.9rem;
		border-radius: 8px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
	}

	.ap-row-icon--blue {
		background: rgba(10, 132, 255, 0.2);
		color: #64d2ff;
	}

	.ap-row-icon--purple {
		background: rgba(191, 90, 242, 0.2);
		color: #da8fff;
	}

	.ap-row-icon--green {
		background: rgba(48, 209, 88, 0.2);
		color: #63e683;
	}

	.ap-row-icon--amber {
		background: rgba(255, 159, 10, 0.2);
		color: #ffb340;
	}

	.ap-row-title {
		font-size: 0.84rem;
		font-weight: 550;
		line-height: 1.25;
	}

	.ap-row-sub {
		font-size: 0.73rem;
		color: rgba(235, 235, 245, 0.58);
		line-height: 1.3;
	}

	.ap-restore-controls {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.ap-segmented {
		display: inline-grid;
		grid-template-columns: 1fr 1fr;
		padding: 2px;
		border-radius: 9px;
		background: rgba(0, 0, 0, 0.35);
		border: 1px solid rgba(255, 255, 255, 0.08);
	}

	.ap-seg-btn {
		border: 0;
		background: transparent;
		color: rgba(235, 235, 245, 0.65);
		font: inherit;
		font-size: 0.73rem;
		font-weight: 550;
		padding: 0.28rem 0.6rem;
		border-radius: 7px;
		cursor: pointer;
		transition: background 0.15s ease, color 0.15s ease;
	}

	.ap-seg-btn.is-active {
		background: rgba(255, 255, 255, 0.16);
		color: #ffffff;
	}

	.ap-file-label {
		cursor: pointer;
	}

	.ap-feedback {
		padding: 0.65rem 0.85rem;
		border-radius: 12px;
		background: rgba(10, 132, 255, 0.14);
		border: 1px solid rgba(100, 210, 255, 0.28);
		color: #b8e7ff;
		font-size: 0.8rem;
		line-height: 1.4;
	}

	.ap-feedback--error {
		background: rgba(255, 69, 58, 0.15);
		border-color: rgba(255, 69, 58, 0.35);
		color: #ffb3ae;
	}

	.ap-sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	@media (max-width: 600px) {
		dialog.os-apple-sheet {
			width: calc(100vw - 0.85rem);
			max-height: 92dvh;
			border-radius: 20px;
		}
		.ap-sheet-header {
			padding: 0.95rem 1rem 0.85rem;
		}
		.ap-sheet-body {
			padding: 0.9rem 1rem max(1rem, env(safe-area-inset-bottom, 0px));
		}
		.ap-close-btn {
			width: 2.35rem;
			height: 2.35rem;
		}
		.ap-list-row--restore {
			flex-direction: column;
			align-items: stretch;
		}
		.ap-restore-controls {
			justify-content: space-between;
		}
		.ap-input {
			font-size: 1rem;
		}
	}
</style>
