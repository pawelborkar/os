<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { NoteScope } from '$lib/db/dexie';
	import {
		NOTE_EDITOR_LANGUAGES,
		detectNoteLanguage,
		formatLanguageLabel,
		highlightNoteSource
	} from '$lib/markdown/highlight';
	import { handleMarkdownTextareaKeydown, renderNotePreview } from '$lib/markdown/render';
	import type { CardSeedInput } from '$lib/srs/fsrs';
	import { studyStore } from '$lib/stores/study.svelte';

	interface Props {
		noteKey: string;
		scope: NoteScope;
		page: string;
		title: string;
		cardSeed?: CardSeedInput;
		placeholder?: string;
		compact?: boolean;
	}

	let {
		noteKey,
		scope,
		page,
		title,
		cardSeed,
		placeholder = 'Write Markdown notes, complexity, gotchas, or follow-up links… (Tab indents · Cmd/Ctrl+B bold · Cmd/Ctrl+E code)',
		compact = false
	}: Props = $props();

	const PRESET_TAGS = ['tricky', 'asked', 'revisit'] as const;
	const instanceId = $props.id();

	let mode = $state<'write' | 'preview'>('write');
	let languageOverride = $state<string>('auto');
	let draft = $state('');
	let tags = $state<string[]>([]);
	let saveStatus = $state('');
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	let pendingPayload: {
		key: string;
		scope: NoteScope;
		page: string;
		title: string;
		markdown: string;
		tags: string[];
	} | null = null;
	let loadedForKey = $state('');

	function flushPendingSave() {
		if (!pendingPayload) return;
		const payload = pendingPayload;
		pendingPayload = null;
		clearTimeout(saveTimer);
		saveTimer = undefined;
		void studyStore.saveNote(payload);
	}

	onMount(() => {
		void studyStore.ensureLoaded();
	});

	onDestroy(() => {
		flushPendingSave();
	});

	$effect(() => {
		const existing = studyStore.getNote(noteKey);
		if (loadedForKey !== noteKey) {
			flushPendingSave();
			loadedForKey = noteKey;
			languageOverride = 'auto';
			draft = existing?.markdown ?? '';
			tags = existing?.tags ? [...existing.tags] : [];
			saveStatus = '';
		}
	});

	const detection = $derived(detectNoteLanguage(draft));
	const activeLanguage = $derived(
		languageOverride === 'auto' ? detection.language : languageOverride
	);
	const activeLanguageLabel = $derived(formatLanguageLabel(activeLanguage));
	const detectedLabel = $derived(formatLanguageLabel(detection.language));
	const highlightedDraft = $derived(
		highlightNoteSource(draft, languageOverride === 'auto' ? 'auto' : languageOverride)
	);
	const previewHtml = $derived(renderNotePreview(draft, activeLanguage));
	const inDeck = $derived(cardSeed ? studyStore.hasCard(cardSeed.key) : false);

	function scheduleSave(nextMarkdown: string, nextTags: string[]) {
		saveStatus = 'Saving…';
		clearTimeout(saveTimer);
		const payload = {
			key: noteKey,
			scope,
			page,
			title,
			markdown: nextMarkdown,
			tags: [...nextTags]
		};
		pendingPayload = payload;
		saveTimer = setTimeout(async () => {
			if (pendingPayload === payload) pendingPayload = null;
			await studyStore.saveNote(payload);
			if (loadedForKey === payload.key) {
				saveStatus = payload.markdown.trim() || payload.tags.length ? 'Saved to IndexedDB' : 'Cleared';
			}
		}, 350);
	}

	function onInput(value: string) {
		draft = value;
		scheduleSave(value, tags);
	}

	function toggleTag(tag: string) {
		const next = tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag];
		tags = next;
		scheduleSave(draft, next);
	}

	async function toggleDeck() {
		if (!cardSeed) return;
		if (inDeck) {
			await studyStore.removeCard(cardSeed.key);
		} else {
			await studyStore.enrollCard(cardSeed);
		}
	}
</script>

<div class="os-note-box">
	<div class="os-note-head">
		<span class="os-note-title">
			Personal Notes · {activeLanguageLabel}
			{#if languageOverride === 'auto' && detection.autoDetected}
				<span class="os-note-lang-badge">auto</span>
			{/if}
		</span>
		<div class="os-note-actions">
			<label class="visually-hidden" for={`note-lang-${instanceId}`}>
				Syntax language for {title}
			</label>
			<select
				id={`note-lang-${instanceId}`}
				class="os-note-select"
				bind:value={languageOverride}
			>
				<option value="auto">Auto ({detectedLabel})</option>
				{#each NOTE_EDITOR_LANGUAGES as lang (lang.id)}
					<option value={lang.id}>{lang.label}</option>
				{/each}
			</select>
			<button
				type="button"
				class="os-note-btn"
				aria-pressed={mode === 'write'}
				onclick={() => (mode = 'write')}
			>
				Edit
			</button>
			<button
				type="button"
				class="os-note-btn"
				aria-pressed={mode === 'preview'}
				onclick={() => (mode = 'preview')}
			>
				Preview
			</button>
			{#if cardSeed}
				<button
					type="button"
					class="os-note-btn"
					aria-pressed={inDeck}
					title={inDeck ? 'In Daily Review — click to remove' : 'Add to Daily Review (FSRS)'}
					onclick={toggleDeck}
				>
					{inDeck ? '✓ In Review' : '+ Daily Review'}
				</button>
			{/if}
		</div>
	</div>

	{#if mode === 'write'}
		<label class="visually-hidden" for={`note-ta-${instanceId}`}>Notes for {title}</label>
		<div class="os-hl-editor">
			<div class="os-hl-grid">
				<pre class="os-hl-backdrop" aria-hidden="true"><code class={`hljs language-${activeLanguage}`}>{@html highlightedDraft.html}</code></pre>
				<textarea
					id={`note-ta-${instanceId}`}
					class="os-note-textarea os-hl-input"
					rows={compact ? 3 : 4}
					spellcheck="false"
					value={draft}
					{placeholder}
					oninput={(e) => onInput(e.currentTarget.value)}
					onkeydown={(e) =>
						handleMarkdownTextareaKeydown(
							e,
							() => draft,
							(next) => onInput(next)
						)}
				></textarea>
			</div>
		</div>
	{:else}
		<div class="os-note-preview">
			{#if draft.trim()}
				{@html previewHtml}
			{:else}
				<p style="opacity:0.6;">No notes written yet. Switch to Edit to jot down insights.</p>
			{/if}
		</div>
	{/if}

	<div class="os-note-foot">
		<div class="os-tag-row" role="group" aria-label="Note tags">
			{#each PRESET_TAGS as tag}
				<button
					type="button"
					class="os-chip"
					aria-pressed={tags.includes(tag)}
					onclick={() => toggleTag(tag)}
				>
					#{tag}
				</button>
			{/each}
		</div>
		<span role="status" aria-live="polite">{saveStatus}</span>
	</div>
</div>

<style>
	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
