<script lang="ts">
	import {
		buildAnkiTsvExport,
		buildNotesMarkdownExport,
		exportWorkspaceSnapshot,
		isValidSnapshot,
		mergeWorkspaceSnapshot
	} from '$lib/sync/backup';
	import {
		clearGitHubAuth,
		loadGitHubAuth,
		saveGitHubToken,
		syncWithGitHubGist,
		verifyGitHubUser,
		type GitHubUser
	} from '$lib/sync/githubGist';
	import { studyStore } from '$lib/stores/study.svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
		onRestored?: () => void;
	}

	let { open, onClose, onRestored }: Props = $props();

	let dialogEl: HTMLDialogElement | undefined = $state();
	let tokenInput = $state('');
	let gistId = $state<string | null>(null);
	let ghUser = $state<GitHubUser | null>(null);
	let statusMsg = $state('');
	let busy = $state(false);
	let importMode = $state<'merge' | 'replace'>('merge');
	let pressedOutside = false;

	$effect(() => {
		if (!dialogEl) return;
		if (open && !dialogEl.open) {
			void studyStore.ensureLoaded();
			const auth = loadGitHubAuth();
			tokenInput = auth.token;
			gistId = auth.gistId;
			if (auth.token && !ghUser) {
				void verifyGitHubUser(auth.token)
					.then((u) => (ghUser = u))
					.catch(() => (ghUser = null));
			}
			dialogEl.showModal();
		} else if (!open && dialogEl.open) {
			dialogEl.close();
		}
	});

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
		statusMsg = `Exported ${snap.notes.length} notes and ${snap.cards.length} FSRS cards.`;
	}

	async function exportNotesMd() {
		await studyStore.ensureLoaded();
		const md = buildNotesMarkdownExport([...studyStore.notesByKey.values()]);
		triggerDownload('os-pawel-notes.md', md, 'text/markdown;charset=utf-8');
		statusMsg = 'Exported Markdown notebook.';
	}

	async function exportAnkiTsv() {
		await studyStore.ensureLoaded();
		const tsv = buildAnkiTsvExport([...studyStore.cardsByKey.values()], studyStore.notesByKey);
		triggerDownload('os-pawel-anki-deck.tsv', tsv, 'text/tab-separated-values;charset=utf-8');
		statusMsg = `Exported ${studyStore.cardsByKey.size} cards to Anki TSV.`;
	}

	async function handleFileImport(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		try {
			const parsed = JSON.parse(await file.text());
			if (!isValidSnapshot(parsed)) {
				statusMsg = 'Invalid backup file (expected version 2 workspace JSON).';
				return;
			}
			const res = await mergeWorkspaceSnapshot(parsed, importMode);
			await studyStore.reload();
			onRestored?.();
			statusMsg = `Restored ${res.notes} notes, ${res.cards} FSRS cards, and ${res.revlogs} review logs.`;
		} catch (err) {
			statusMsg = err instanceof Error ? err.message : 'Failed to import JSON.';
		} finally {
			input.value = '';
		}
	}

	async function connectGitHub() {
		const trimmed = tokenInput.trim();
		if (!trimmed) {
			statusMsg = 'Paste a GitHub Fine-Grained PAT with Gist read/write permission.';
			return;
		}
		busy = true;
		statusMsg = 'Verifying GitHub account…';
		try {
			const user = await verifyGitHubUser(trimmed);
			saveGitHubToken(trimmed);
			ghUser = user;
			statusMsg = `Signed in as @${user.login}. Ready to sync private Gist.`;
		} catch (err) {
			statusMsg = err instanceof Error ? err.message : 'GitHub auth failed.';
		} finally {
			busy = false;
		}
	}

	async function syncNow() {
		const auth = loadGitHubAuth();
		if (!auth.token) {
			statusMsg = 'Connect GitHub first.';
			return;
		}
		busy = true;
		statusMsg = 'Syncing with private GitHub Gist…';
		try {
			const res = await syncWithGitHubGist(auth.token, auth.gistId);
			gistId = res.gistId;
			await studyStore.reload();
			onRestored?.();
			statusMsg = `Synced Gist (${res.counts.notes} notes, ${res.counts.cards} FSRS cards).`;
		} catch (err) {
			statusMsg = err instanceof Error ? err.message : 'Gist sync failed.';
		} finally {
			busy = false;
		}
	}

	function signOutGitHub() {
		clearGitHubAuth();
		tokenInput = '';
		gistId = null;
		ghUser = null;
		statusMsg = 'Disconnected GitHub Gist sync.';
	}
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
				Authenticate with a GitHub Fine-Grained Token (Gists: Read &amp; Write) to sync your notes, FSRS cards, and progress across devices in a private Gist (<code>os-pawel-study-sync.json</code>).
			</p>

			{#if ghUser}
				<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0.75rem;">
					<div style="display:flex;align-items:center;gap:0.6rem;">
						<img
							src={ghUser.avatar_url}
							alt=""
							width="32"
							height="32"
							style="border-radius:999px;"
						/>
						<div>
							<div style="font-weight:600;font-size:0.9rem;">@{ghUser.login}</div>
							<div style="font-size:0.75rem;opacity:0.7;">
								{gistId ? `Gist ID: ${gistId.slice(0, 10)}…` : 'Will auto-create private Gist on sync'}
							</div>
						</div>
					</div>
					<div class="os-tool-bar">
						<button type="button" class="os-pill-btn os-pill-btn--accent" disabled={busy} onclick={syncNow}>
							{busy ? 'Syncing…' : 'Sync Now'}
						</button>
						<button type="button" class="os-pill-btn" disabled={busy} onclick={signOutGitHub}>
							Disconnect
						</button>
					</div>
				</div>
			{:else}
				<div style="display:grid;gap:0.5rem;">
					<label for="os-gh-token" style="font-size:0.8rem;opacity:0.85;">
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
							class="os-pill-btn os-pill-btn--accent"
							disabled={busy}
							onclick={connectGitHub}
						>
							Connect GitHub
						</button>
					</div>
				</div>
			{/if}
		</section>

		{#if statusMsg}
			<p role="status" aria-live="polite" style="margin:0;font-size:0.84rem;color:#93c5fd;">
				{statusMsg}
			</p>
		{/if}
	</div>
</dialog>
