<script lang="ts">
	import {
		getCardRetrievability,
		isCardLeech,
		previewCardRatings,
		type CardSeedInput,
		type Grade
	} from '$lib/srs/fsrs';
	import { studyStore } from '$lib/stores/study.svelte';
	import NoteEditor from './NoteEditor.svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
		starterCandidates?: CardSeedInput[];
		onReviewed?: (cardKey: string) => void;
	}

	let { open, onClose, starterCandidates = [], onReviewed }: Props = $props();

	let dialogEl: HTMLDialogElement | undefined = $state();
	let flipped = $state(false);
	let scratchpad = $state('');
	let sessionReviewed = $state(0);
	let pressedOutside = false;

	const currentCard = $derived(studyStore.dueCards[0] ?? null);
	const ratingPreviews = $derived(currentCard ? previewCardRatings(currentCard) : []);
	const leech = $derived(currentCard ? isCardLeech(currentCard) : false);
	const retrievabilityPct = $derived(
		currentCard ? Math.round(getCardRetrievability(currentCard) * 100) : 100
	);

	$effect(() => {
		if (!dialogEl) return;
		if (open && !dialogEl.open) {
			flipped = false;
			scratchpad = '';
			void studyStore.ensureLoaded();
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
		if (pressedOutside && isOutsideDialog(e, dialogEl)) {
			dialogEl.close();
		}
		pressedOutside = false;
	}

	async function gradeCurrent(grade: Grade) {
		if (!currentCard) return;
		const key = currentCard.key;
		await studyStore.reviewCard(key, grade);
		sessionReviewed += 1;
		flipped = false;
		scratchpad = '';
		onReviewed?.(key);
	}

	async function enrollMore() {
		await studyStore.enrollBatch(starterCandidates, 10);
	}

	function handleKeydown(e: KeyboardEvent) {
		if (!open || !currentCard) return;
		const tag = (e.target as HTMLElement | null)?.tagName;
		if (tag === 'TEXTAREA' || tag === 'INPUT') return;

		if (e.code === 'Space' && !flipped) {
			e.preventDefault();
			flipped = true;
		} else if (flipped && ['1', '2', '3', '4'].includes(e.key)) {
			e.preventDefault();
			const idx = Number(e.key) - 1;
			const target = ratingPreviews[idx];
			if (target) void gradeCurrent(target.grade);
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<dialog
	bind:this={dialogEl}
	class="os-dialog"
	closedby="any"
	aria-labelledby="os-srs-dialog-title"
	onclose={handleCloseEvent}
	onpointerdown={handlePointerDown}
	onpointerup={handlePointerUp}
>
	<div class="os-dialog-head">
		<div>
			<h1 id="os-srs-dialog-title">FSRS Spaced Repetition</h1>
			<div style="font-size:0.78rem;opacity:0.72;">
				Due now: {studyStore.dueCount} · Enrolled cards: {studyStore.cardsByKey.size} · Session: {sessionReviewed}
			</div>
		</div>
		<button type="button" class="os-dialog-close" onclick={() => dialogEl?.close()}>Close</button>
	</div>

	<div class="os-dialog-body">
		{#if currentCard}
			<div class="os-srs-card">
				<div class="os-srs-meta">
					<span>{currentCard.category}</span>
					{#if currentCard.priority}<span>· {currentCard.priority}</span>{/if}
					<span>· Reps: {currentCard.card.reps}</span>
					<span>· Lapses: {currentCard.card.lapses}</span>
					<span>· Recall est: {retrievabilityPct}%</span>
				</div>

				<h2 style="margin:0;font-size:1.08rem;">{currentCard.title}</h2>
				<p style="margin:0;white-space:pre-line;opacity:0.9;">{currentCard.front}</p>

				{#if currentCard.code}
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<pre
						class="cr-source-code"
						tabindex="0"
						role="region"
						aria-label="Flashcard code snippet"
						style="margin:0;padding:0.75rem;border-radius:8px;background:rgba(0,0,0,0.45);overflow-x:auto;font-size:0.82rem;"
					><code>{currentCard.code}</code></pre>
				{/if}

				{#if !flipped}
					<label style="display:grid;gap:0.35rem;font-size:0.8rem;">
						<span style="opacity:0.75;">Quick recall scratchpad (optional before flipping)</span>
						<textarea
							class="os-note-textarea"
							rows="2"
							bind:value={scratchpad}
							placeholder="Write a 1-line mental answer, output, or complexity before revealing…"
						></textarea>
					</label>
					<div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
						<button
							type="button"
							class="os-pill-btn os-pill-btn--accent"
							onclick={() => (flipped = true)}
						>
							Reveal Answer (Space)
						</button>
					</div>
				{:else}
					{#if leech}
						<div class="os-leech-banner">
							<strong>Weak spot detected ({currentCard.card.lapses} lapses):</strong> Summarize the core invariant in your personal notes below so it sticks.
						</div>
					{/if}

					{#if currentCard.output}
						<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
						<pre
							tabindex="0"
							role="region"
							aria-label="Expected output or reference code"
							style="margin:0;padding:0.75rem;border-radius:8px;background:rgba(0,0,0,0.45);overflow-x:auto;font-size:0.82rem;"
						><code>{currentCard.output}</code></pre>
					{/if}

					<div style="padding:0.75rem;border-radius:8px;background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.25);">
						<div style="font-size:0.74rem;text-transform:uppercase;letter-spacing:0.06em;opacity:0.75;margin-bottom:0.35rem;">
							Model Answer
						</div>
						<p style="margin:0;white-space:pre-line;line-height:1.55;">{currentCard.back}</p>
						{#if currentCard.follow}
							<p style="margin:0.55rem 0 0;font-size:0.85rem;opacity:0.85;">
								<strong>Follow-up:</strong> {currentCard.follow}
							</p>
						{/if}
						{#if currentCard.ref}
							<p style="margin:0.5rem 0 0;font-size:0.8rem;">
								<a href={currentCard.ref} target="_blank" rel="noopener noreferrer" style="color:#7fd7f8;">
									Reference docs ↗
								</a>
							</p>
						{/if}
					</div>

					<NoteEditor
						noteKey={`item:${currentCard.key}`}
						scope="item"
						page={currentCard.page}
						title={currentCard.title}
						compact={true}
					/>

					<div class="os-srs-ratings" role="group" aria-label="Rate recall">
						{#each ratingPreviews as p, idx}
							<button
								type="button"
								class="os-rate-btn"
								data-grade={p.grade}
								onclick={() => gradeCurrent(p.grade)}
							>
								<strong>{idx + 1}. {p.label}</strong>
								<span class="os-rate-ivl">{p.intervalText}</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>
		{:else}
			<div class="os-srs-card">
				<h2 style="margin:0;font-size:1.05rem;">All caught up for now!</h2>
				<p style="margin:0;opacity:0.82;">
					{studyStore.cardsByKey.size === 0
						? 'Your FSRS deck is empty. Enroll 10 high-yield 80/20 cards or click "+ Add to FSRS" on any question or note.'
						: `You have 0 due cards across ${studyStore.cardsByKey.size} enrolled cards.`}
				</p>
				{#if starterCandidates.length > 0}
					<div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
						<button type="button" class="os-pill-btn os-pill-btn--accent" onclick={enrollMore}>
							+ Enroll 10 80/20 Cards
						</button>
					</div>
				{/if}
			</div>
		{/if}
	</div>
</dialog>
