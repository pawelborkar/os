<script lang="ts">
	import {
		buildAnkiTsvExport,
		buildNotesMarkdownExport,
		exportWorkspaceSnapshot,
		isValidSnapshot,
		mergeWorkspaceSnapshot
	} from '$lib/sync/backup';
	import { getGistWebUrl, type GistSyncMode } from '$lib/sync/githubGist';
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
	let importMode = $state<'merge' | 'replace'>('merge');
	let pressedOutside = false;
	let seenRevision = syncStore.revision;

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
			void studyStore.ensureLoaded();
			void syncStore.ensureUserLoaded();
			dialogEl.showModal();
		} else if (!open && dialogEl.open) {
			dialogEl.close();
		}
	});

	function formatSyncTime(ts: number | null): string {
		if (!ts) return 'Not synced yet';
		try {
			return new Intl.DateTimeFormat(undefined, {
				dateStyle: 'medium',
				timeStyle: 'short'
			}).format(new Date(ts));
		} catch {
			return new Date(ts).toLocaleString();
		}
	}

	function handleCloseEvent() {
		if (dialogEl) dialogEl.returnValue = '';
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
		if (pressedOutside && isOutsideDialog(e, dialogEl)) dialogEl.close();
		pressedOutside = false;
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
		localMsg = `Exported ${snap.notes.length} notes and ${snap.cards.length} FSRS cards.`;
	}

	async function exportNotesMd() {
		await studyStore.ensureLoaded();
		const md = buildNotesMarkdownExport([...studyStore.notesByKey.values()]);
		triggerDownload('os-pawel-notes.md', md, 'text/markdown;charset=utf-8');
		localMsg = 'Exported Markdown notebook.';
	}

	async function exportAnkiTsv() {
		await studyStore.ensureLoaded();
		const tsv = buildAnkiTsvExport([...studyStore.cardsByKey.values()], studyStore.notesByKey);
		triggerDownload('os-pawel-anki-deck.tsv', tsv, 'text/tab-separated-values;charset=utf-8');
		localMsg = `Exported ${studyStore.cardsByKey.size} cards to Anki TSV.`;
	}

	async function handleFileImport(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		try {
			const parsed = JSON.parse(await file.text());
			if (!isValidSnapshot(parsed)) {
				localMsg = 'Invalid backup file (expected version 2 workspace JSON).';
				return;
			}
			const res = await mergeWorkspaceSnapshot(parsed, importMode);
			await studyStore.reload();
			onRestored?.();
			localMsg = `Restored ${res.notes} notes, ${res.cards} FSRS cards, and ${res.revlogs} review logs.`;
		} catch (err) {
			localMsg = err instanceof Error ? err.message : 'Failed to import JSON.';
		} finally {
			input.value = '';
		}
	}

	function handleOAuthLogin() {
		localMsg = '';
		try {
			syncStore.startOAuth();
		} catch (err) {
			localMsg = err instanceof Error ? err.message : 'Unable to start GitHub sign-in.';
		}
	}

	async function connectToken() {
		localMsg = '';
		await syncStore.connectWithToken(tokenInput);
		if (syncStore.user) {
			tokenInput = '';
		}
	}

	async function runSync(mode: GistSyncMode) {
		localMsg = '';
		await syncStore.syncNow(mode);
	}

	function signOutGitHub() {
		localMsg = '';
		tokenInput = '';
		syncStore.disconnect();
	}

	const feedbackMsg = $derived(localMsg || syncStore.statusMessage);
</script>

<dialog
	bind:this={dialogEl}
	class="os-dialog"
	closedby="any"
	aria-labelledby="os-backup-dialog-title"
	onclose={handleCloseEvent}
	onpointerdown={handlePointerDown}
	onpointerup={handlePointerUp}
>
	<div class="os-dialog-head">
		<h1 id="os-backup-dialog-title">Backup, Export &amp; GitHub Gist Sync</h1>
		<button type="button" class="os-dialog-close" onclick={() => dialogEl?.close()}>Close</button>
	</div>

	<div class="os-dialog-body">
		<section class="os-sync-section">
			<h2>Local-First Exports (IndexedDB + Progress)</h2>
			<p style="margin:0;font-size:0.84rem;opacity:0.78;">
				Stored locally in IndexedDB ({studyStore.noteCount} notes · {studyStore.cardsByKey.size} FSRS cards).
			</p>
			<div class="os-tool-bar">
				<button type="button" class="os-pill-btn os-pill-btn--accent" onclick={exportJson}>
					Export Full JSON Backup
				</button>
				<button type="button" class="os-pill-btn" onclick={exportNotesMd}>
					Export Notes (.md)
				</button>
				<button type="button" class="os-pill-btn" onclick={exportAnkiTsv}>
					Export Anki Deck (.tsv)
				</button>
			</div>

			<div style="display:flex;flex-wrap:wrap;gap:0.65rem;align-items:center;margin-top:0.35rem;">
				<label style="font-size:0.82rem;display:inline-flex;align-items:center;gap:0.35rem;">
					<span>Import mode:</span>
					<select class="os-input" style="width:auto;" bind:value={importMode}>
						<option value="merge">Smart merge (recommended)</option>
						<option value="replace">Replace local</option>
					</select>
				</label>
				<label class="os-pill-btn" style="cursor:pointer;">
					Restore JSON Backup
					<input type="file" accept="application/json,.json" hidden onchange={handleFileImport} />
				</label>
			</div>
		</section>

		<section class="os-sync-section">
			<h2>GitHub Gist Sync (Private Cloud Backup)</h2>
			<p style="margin:0;font-size:0.82rem;opacity:0.78;">
				Syncs your notes, FSRS cards, review history, and checklist progress to a private GitHub Gist (<code>os-pawel-study-sync.json</code>). Auto-syncs quietly after changes when connected.
			</p>

			{#if syncStore.user}
				<div style="display:grid;gap:0.75rem;">
					<div
						style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0.75rem;"
					>
						<div style="display:flex;align-items:center;gap:0.6rem;">
							<img
								src={syncStore.user.avatar_url}
								alt=""
								width="34"
								height="34"
								style="border-radius:999px;"
							/>
							<div>
								<div style="font-weight:600;font-size:0.9rem;">@{syncStore.user.login}</div>
								<div style="font-size:0.75rem;opacity:0.74;display:flex;flex-wrap:wrap;gap:0.5rem;">
									<span>Last synced: {formatSyncTime(syncStore.lastSyncedAt)}</span>
									{#if syncStore.gistId}
										<a
											href={getGistWebUrl(syncStore.gistId)}
											target="_blank"
											rel="noopener noreferrer"
											style="color:#93c5fd;text-decoration:underline;"
										>
											Gist #{syncStore.gistId.slice(0, 8)} ↗
										</a>
									{/if}
								</div>
							</div>
						</div>

						<div class="os-tool-bar">
							<button
								type="button"
								class="os-pill-btn os-pill-btn--accent"
								disabled={syncStore.syncing}
								onclick={() => runSync('merge')}
							>
								{syncStore.syncing ? 'Syncing…' : 'Sync Now'}
							</button>
							<button
								type="button"
								class="os-pill-btn"
								disabled={syncStore.syncing}
								onclick={signOutGitHub}
							>
								Disconnect
							</button>
						</div>
					</div>

					<details style="font-size:0.8rem;opacity:0.86;">
						<summary style="cursor:pointer;user-select:none;">Advanced sync actions</summary>
						<div class="os-tool-bar" style="margin-top:0.5rem;">
							<button
								type="button"
								class="os-pill-btn"
								disabled={syncStore.syncing}
								onclick={() => runSync('push')}
								title="Overwrite remote Gist with your current local data (use after deleting notes/cards)"
							>
								Push Local (Overwrite Gist)
							</button>
							<button
								type="button"
								class="os-pill-btn"
								disabled={syncStore.syncing}
								onclick={() => runSync('pull')}
								title="Replace local browser data with the snapshot stored in your Gist"
							>
								Pull Gist (Replace Local)
							</button>
						</div>
					</details>
				</div>
			{:else}
				<div style="display:grid;gap:0.65rem;">
					{#if syncStore.oauthConfigured}
						<div>
							<button
								type="button"
								class="os-pill-btn os-pill-btn--accent"
								disabled={syncStore.syncing}
								onclick={handleOAuthLogin}
							>
								Sign in with GitHub
							</button>
						</div>
					{:else}
						<p style="margin:0;font-size:0.78rem;opacity:0.74;">
							Set <code>VITE_GITHUB_CLIENT_ID</code> in your build environment (plus <code>GITHUB_CLIENT_SECRET</code> in Cloudflare Pages) to enable 1-click GitHub OAuth, or connect using a Fine-Grained Token below.
						</p>
					{/if}

					<details open={!syncStore.oauthConfigured} style="font-size:0.82rem;">
						<summary style="cursor:pointer;user-select:none;opacity:0.85;">
							{syncStore.oauthConfigured ? 'Or paste a Fine-Grained PAT manually' : 'Connect with Fine-Grained Token (Gists: Read & Write)'}
						</summary>
						<div style="display:grid;gap:0.5rem;margin-top:0.5rem;">
							<label for="os-gh-token" style="font-size:0.78rem;opacity:0.8;">
								GitHub Token (stored only in this browser)
							</label>
							<div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
								<input
									id="os-gh-token"
									type="password"
									class="os-input"
									style="flex:1 1 14rem;"
									bind:value={tokenInput}
									placeholder="github_pat_... or ghp_..."
									autocomplete="off"
								/>
								<button
									type="button"
									class="os-pill-btn"
									disabled={syncStore.syncing}
									onclick={connectToken}
								>
									Connect Token
								</button>
							</div>
						</div>
					</details>
				</div>
			{/if}
		</section>

		{#if feedbackMsg}
			<p role="status" aria-live="polite" style="margin:0;font-size:0.84rem;color:#93c5fd;">
				{feedbackMsg}
			</p>
		{/if}
	</div>
</dialog>
