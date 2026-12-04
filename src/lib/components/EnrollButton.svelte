<script lang="ts">
	import type { CardSeedInput } from '$lib/srs/fsrs';
	import { studyStore } from '$lib/stores/study.svelte';

	interface Props {
		seed: CardSeedInput;
		compact?: boolean;
		onOpenReview?: (cardKey: string) => void;
		onToggled?: (enrolled: boolean) => void;
	}

	let { seed, compact = true, onOpenReview, onToggled }: Props = $props();

	const card = $derived(studyStore.cardsByKey.get(seed.key));
	const inDeck = $derived(Boolean(card));
	const isDueNow = $derived(studyStore.isDue(seed.key));
	const isSuspended = $derived(Boolean(card?.suspended));

	async function toggleEnroll(e: MouseEvent) {
		e.stopPropagation();
		if (inDeck) {
			await studyStore.removeCard(seed.key);
			onToggled?.(false);
		} else {
			await studyStore.enrollCard(seed);
			onToggled?.(true);
		}
	}

	function openCardReview(e: MouseEvent) {
		e.stopPropagation();
		onOpenReview?.(seed.key);
	}
</script>

<span class="os-enroll-wrap">
	{#if isDueNow && onOpenReview}
		<button
			type="button"
			class="os-due-chip"
			title="Due now — click to practice in Daily Review"
			onclick={openCardReview}
		>
			Due
		</button>
	{:else if isDueNow}
		<span class="os-due-chip is-static" title="Due in Daily Review">Due</span>
	{/if}
	<button
		type="button"
		class="os-enroll-btn"
		class:is-compact={compact}
		class:is-enrolled={inDeck}
		class:is-suspended={isSuspended}
		aria-pressed={inDeck}
		title={isSuspended
			? 'Suspended in Daily Review — click to remove'
			: inDeck
				? 'In Daily Review — click to remove'
				: 'Add to Daily Review (FSRS)'}
		onclick={toggleEnroll}
	>
		{#if isSuspended}
			Paused
		{:else if inDeck}
			✓ Review
		{:else}
			+ Review
		{/if}
	</button>
</span>
