<script lang="ts">
	import {
		getCardRetrievability,
		getCardStatusInfo,
		inferCodeLanguage,
		isCardDue,
		isCardLeech,
		previewCardRatings,
		Rating,
		sortStudyAheadCards,
		State,
		type CardSeedInput,
		type Grade
	} from '$lib/srs/fsrs';
	import { ALL_STARTER_CANDIDATES, CURATED_PACKS, type StudyPack } from '$lib/srs/packs';
	import { highlightCode } from '$lib/markdown/highlight';
	import { renderSafeMarkdown } from '$lib/markdown/render';
	import { studyStore, type ReviewUndoEntry } from '$lib/stores/study.svelte';
	import NoteEditor from './NoteEditor.svelte';

	type DialogTab = 'review' | 'deck' | 'stats';
	type DeckFilter = 'all' | 'due' | 'scheduled' | 'suspended' | 'leech';

	interface Props {
		open: boolean;
		onClose: () => void;
		starterCandidates?: CardSeedInput[];
		onReviewed?: (cardKey: string) => void;
		initialTab?: DialogTab;
		focusCardKey?: string | null;
	}

	const HINT_STORAGE_KEY = 'os-daily-review-hint-dismissed-v1';

	const RATING_CUES: Record<Grade, string> = {
		[Rating.Again]: 'Forgot',
		[Rating.Hard]: 'Struggled',
		[Rating.Good]: 'Recalled',
		[Rating.Easy]: 'Instant'
	};

	let {
		open,
		onClose,
		starterCandidates = [],
		onReviewed,
		initialTab = 'review',
		focusCardKey = null
	}: Props = $props();

	let dialogEl: HTMLDialogElement | undefined = $state();
	let revealBtnEl: HTMLButtonElement | undefined = $state();
	let answerEl: HTMLDivElement | undefined = $state();
	let scratchpadEl: HTMLTextAreaElement | undefined = $state();
	let drawerEl: HTMLElement | undefined = $state();
	let dragHandleEl: HTMLButtonElement | undefined = $state();
	let tabEls = $state<Record<DialogTab, HTMLButtonElement | undefined>>({
		review: undefined,
		deck: undefined,
		stats: undefined
	});
	let lastNotesTriggerEl: HTMLElement | null = null;

	let activeTab = $state<DialogTab>('review');
	let scopeFilter = $state<string>('all');
	let studyAheadMode = $state(false);
	let studyAheadKeys = $state<string[]>([]);
	let pinnedCardKey = $state<string | null>(null);
	let hintDismissed = $state(false);

	let deckSearch = $state('');
	let deckFilter = $state<DeckFilter>('all');
	let deckLimit = $state(40);

	let flipped = $state(false);
	let scratchpad = $state('');
	let showScratchpad = $state(false);
	let showNotes = $state(false);
	let showInfo = $state(false);
	let sessionReviewed = $state(0);
	let sessionCounts = $state({ again: 0, hard: 0, good: 0, easy: 0 });
	let undoStack = $state<ReviewUndoEntry[]>([]);
	let buriedKeys = $state<Set<string>>(new Set());
	let cardSeconds = $state(0);
	let statusFeedback = $state('');
	let drawerHeightPx = $state<number | null>(null);
	let isDraggingDrawer = $state(false);
	let drawerAnnouncement = $state('');
	let dragStartY = 0;
	let dragStartHeight = 0;
	let lastRawDragHeight = 0;
	let dragMoved = false;
	let pressedOutside = false;

	const effectiveStarterCandidates = $derived(
		starterCandidates.length > 0 ? starterCandidates : ALL_STARTER_CANDIDATES
	);

	const activeDueAll = $derived(studyStore.dueCards.filter((c) => !buriedKeys.has(c.key)));

	const dueCategories = $derived.by(() => {
		const counts = new Map<string, number>();
		for (const c of activeDueAll) {
			counts.set(c.category, (counts.get(c.category) ?? 0) + 1);
		}
		return [...counts.entries()].sort((a, b) => b[1] - a[1]);
	});

	const studyAheadPool = $derived.by(() => {
		const now = new Date();
		const allCards = [...studyStore.cardsByKey.values()];
		return sortStudyAheadCards(allCards, now).filter((c) => !buriedKeys.has(c.key));
	});

	const reviewQueue = $derived.by(() => {
		if (pinnedCardKey) {
			const pinned = studyStore.cardsByKey.get(pinnedCardKey);
			if (pinned && !buriedKeys.has(pinned.key)) {
				const rest = activeDueAll.filter((c) => c.key !== pinned.key);
				return [pinned, ...rest];
			}
		}
		if (studyAheadMode) {
			const byKey = studyStore.cardsByKey;
			return studyAheadKeys
				.map((k) => byKey.get(k))
				.filter((c): c is NonNullable<typeof c> => Boolean(c && !c.suspended && !buriedKeys.has(c.key)));
		}
		if (scopeFilter === 'all') return activeDueAll;
		return activeDueAll.filter((c) => c.category === scopeFilter);
	});

	const currentCard = $derived(reviewQueue[0] ?? null);
	const ratingPreviews = $derived(currentCard ? previewCardRatings(currentCard) : []);
	const leech = $derived(currentCard ? isCardLeech(currentCard) : false);
	const retrievabilityPct = $derived(
		currentCard ? Math.round(getCardRetrievability(currentCard) * 100) : 100
	);

	const codeLang = $derived(currentCard ? inferCodeLanguage(currentCard.category) : 'plaintext');
	const highlightedCodeHtml = $derived(
		currentCard?.code ? highlightCode(currentCard.code, codeLang).html : ''
	);
	const highlightedOutputHtml = $derived(
		currentCard?.output ? highlightCode(currentCard.output, codeLang).html : ''
	);

	const queueCounts = $derived.by(() => {
		let newCount = 0;
		let learnCount = 0;
		let reviewCount = 0;
		for (const item of activeDueAll) {
			if (item.card.state === State.New) newCount += 1;
			else if (item.card.state === State.Learning || item.card.state === State.Relearning)
				learnCount += 1;
			else reviewCount += 1;
		}
		return { newCount, learnCount, reviewCount };
	});

	const totalSessionWork = $derived(sessionReviewed + reviewQueue.length);
	const progressPct = $derived(
		totalSessionWork > 0 ? Math.round((sessionReviewed / totalSessionWork) * 100) : 100
	);

	const currentStateLabel = $derived.by(() => {
		if (!currentCard) return '';
		switch (currentCard.card.state) {
			case State.New:
				return 'New';
			case State.Learning:
				return 'Learning';
			case State.Relearning:
				return 'Relearning';
			case State.Review:
				return 'Review';
			default:
				return 'Card';
		}
	});

	const existingNote = $derived(
		currentCard ? studyStore.getNote(`item:${currentCard.key}`) : undefined
	);
	const existingNoteHtml = $derived(
		existingNote?.markdown.trim() ? renderSafeMarkdown(existingNote.markdown) : ''
	);
	const accuracyPct = $derived(
		sessionReviewed > 0
			? Math.round(((sessionCounts.good + sessionCounts.easy) / sessionReviewed) * 100)
			: 100
	);
	const formattedTimer = $derived.by(() => {
		const capped = Math.min(cardSeconds, 120);
		const m = Math.floor(capped / 60);
		const s = capped % 60;
		return `${m}:${String(s).padStart(2, '0')}${cardSeconds > 120 ? '+' : ''}`;
	});

	const stats = $derived(studyStore.reviewStats);
	const maxForecastCount = $derived(
		Math.max(1, ...stats.forecast.map((d) => d.count))
	);

	const filteredDeckCards = $derived.by(() => {
		const now = new Date();
		const q = deckSearch.trim().toLowerCase();
		const all = [...studyStore.cardsByKey.values()];
		const matched = all.filter((c) => {
			if (deckFilter === 'due' && !isCardDue(c, now)) return false;
			if (deckFilter === 'scheduled' && (c.suspended || isCardDue(c, now))) return false;
			if (deckFilter === 'suspended' && !c.suspended) return false;
			if (deckFilter === 'leech' && !isCardLeech(c)) return false;
			if (!q) return true;
			return (
				c.title.toLowerCase().includes(q) ||
				c.category.toLowerCase().includes(q) ||
				c.page.toLowerCase().includes(q)
			);
		});
		return matched.sort((a, b) => {
			const aDue = isCardDue(a, now) ? 0 : a.suspended ? 2 : 1;
			const bDue = isCardDue(b, now) ? 0 : b.suspended ? 2 : 1;
			if (aDue !== bDue) return aDue - bDue;
			return new Date(a.card.due).getTime() - new Date(b.card.due).getTime();
		});
	});

	const remainingStarterCount = $derived(
		effectiveStarterCandidates.filter((c) => !studyStore.hasCard(c.key)).length
	);

	$effect(() => {
		if (scopeFilter !== 'all' && !dueCategories.some(([cat]) => cat === scopeFilter)) {
			scopeFilter = 'all';
		}
	});

	$effect(() => {
		if (!dialogEl) return;
		if (open && !dialogEl.open) {
			activeTab = initialTab;
			scopeFilter = 'all';
			studyAheadMode = false;
			studyAheadKeys = [];
			pinnedCardKey = focusCardKey ?? null;
			flipped = false;
			scratchpad = '';
			showScratchpad = false;
			showNotes = false;
			statusFeedback = '';
			cardSeconds = 0;
			deckLimit = 40;
			try {
				hintDismissed = window.localStorage.getItem(HINT_STORAGE_KEY) === '1';
			} catch {
				hintDismissed = false;
			}
			void studyStore.ensureLoaded();
			dialogEl.showModal();
		} else if (!open && dialogEl.open) {
			dialogEl.close();
		}
	});

	$effect(() => {
		if (!open || activeTab !== 'review' || !currentCard || flipped) return;
		const timer = setInterval(() => {
			cardSeconds += 1;
		}, 1000);
		return () => clearInterval(timer);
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

	function dismissHint() {
		hintDismissed = true;
		try {
			window.localStorage.setItem(HINT_STORAGE_KEY, '1');
		} catch {
			// Ignore
		}
	}

	function switchTab(tab: DialogTab, focusTabBtn = false) {
		if (showNotes) closeNotesDrawer();
		activeTab = tab;
		if (focusTabBtn) {
			queueMicrotask(() => tabEls[tab]?.focus({ preventScroll: true }));
		}
	}

	function handleTabKeydown(e: KeyboardEvent) {
		const order: DialogTab[] = ['review', 'deck', 'stats'];
		const idx = order.indexOf(activeTab);
		if (idx === -1) return;
		let nextIdx = -1;
		if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
		else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
		else if (e.key === 'Home') nextIdx = 0;
		else if (e.key === 'End') nextIdx = order.length - 1;
		if (nextIdx !== -1) {
			e.preventDefault();
			switchTab(order[nextIdx], true);
		}
	}

	function resetCardUi(focusReveal = true) {
		flipped = false;
		scratchpad = '';
		showScratchpad = false;
		showNotes = false;
		cardSeconds = 0;
		if (focusReveal && activeTab === 'review') {
			queueMicrotask(() => revealBtnEl?.focus({ preventScroll: true }));
		}
	}

	function revealAnswer() {
		if (!currentCard || flipped) return;
		flipped = true;
		queueMicrotask(() => answerEl?.focus({ preventScroll: true }));
	}

	function adjustSessionCount(grade: Grade, delta: 1 | -1) {
		if (grade === Rating.Again)
			sessionCounts = { ...sessionCounts, again: Math.max(0, sessionCounts.again + delta) };
		else if (grade === Rating.Hard)
			sessionCounts = { ...sessionCounts, hard: Math.max(0, sessionCounts.hard + delta) };
		else if (grade === Rating.Good)
			sessionCounts = { ...sessionCounts, good: Math.max(0, sessionCounts.good + delta) };
		else if (grade === Rating.Easy)
			sessionCounts = { ...sessionCounts, easy: Math.max(0, sessionCounts.easy + delta) };
	}

	async function gradeCurrent(grade: Grade) {
		if (!currentCard) return;
		const key = currentCard.key;
		const res = await studyStore.reviewCardWithUndo(key, grade);
		if (res) {
			undoStack = [...undoStack.slice(-29), res.undoEntry];
			sessionReviewed += 1;
			adjustSessionCount(grade, 1);
			statusFeedback = '';
		}
		if (pinnedCardKey === key) pinnedCardKey = null;
		if (studyAheadMode) {
			studyAheadKeys = studyAheadKeys.filter((k) => k !== key);
			if (studyAheadKeys.length === 0) studyAheadMode = false;
		}
		resetCardUi(true);
		onReviewed?.(key);
	}

	function buryCurrent() {
		if (!currentCard) return;
		const key = currentCard.key;
		const next = new Set(buriedKeys);
		next.add(key);
		buriedKeys = next;
		if (pinnedCardKey === key) pinnedCardKey = null;
		statusFeedback = `Skipped "${currentCard.title}" for this session.`;
		resetCardUi(true);
	}

	function unburyAll() {
		buriedKeys = new Set();
		statusFeedback = 'Restored skipped cards to the queue.';
		resetCardUi(true);
	}

	async function suspendCurrent() {
		if (!currentCard) return;
		const key = currentCard.key;
		const res = await studyStore.setCardSuspended(key, true);
		if (res) {
			undoStack = [...undoStack.slice(-29), res.undoEntry];
			statusFeedback = `Paused "${currentCard.title}". Press Z to undo or manage in Deck & Packs.`;
		}
		if (pinnedCardKey === key) pinnedCardKey = null;
		resetCardUi(true);
	}

	async function undoLast() {
		const last = undoStack.at(-1);
		if (!last) return;
		undoStack = undoStack.slice(0, -1);
		await studyStore.undoReview(last);
		if (last.kind === 'review') {
			sessionReviewed = Math.max(0, sessionReviewed - 1);
			adjustSessionCount(last.grade, -1);
			statusFeedback = `Undid last review for "${last.previousCard.title}".`;
		} else {
			statusFeedback = `Resumed "${last.previousCard.title}".`;
		}
		resetCardUi(true);
	}

	async function enrollMore() {
		const added = await studyStore.enrollBatch(effectiveStarterCandidates, 10);
		if (added > 0) {
			studyAheadMode = false;
			statusFeedback = `Added ${added} high-yield cards to Daily Review.`;
			resetCardUi(true);
		} else {
			statusFeedback = 'All starter cards are already in your deck — pick more in Deck & Packs.';
		}
	}

	function startStudyAhead(limit = 10) {
		const batch = studyAheadPool.slice(0, limit).map((c) => c.key);
		if (!batch.length) return;
		studyAheadKeys = batch;
		studyAheadMode = true;
		pinnedCardKey = null;
		statusFeedback = `Study Ahead: practicing ${batch.length} scheduled card${batch.length === 1 ? '' : 's'}.`;
		resetCardUi(true);
	}

	function exitStudyAhead() {
		studyAheadMode = false;
		studyAheadKeys = [];
		statusFeedback = '';
		resetCardUi(true);
	}

	async function enrollPackBatch(pack: StudyPack, limit?: number) {
		const res = await studyStore.enrollPack(pack.candidates, limit ?? pack.candidates.length);
		if (res.added > 0) {
			statusFeedback = `Added ${res.added} card${res.added === 1 ? '' : 's'} from "${pack.title}".`;
		} else {
			statusFeedback = `All cards from "${pack.title}" are already in your deck.`;
		}
	}

	function reviewDeckCard(key: string) {
		pinnedCardKey = key;
		studyAheadMode = false;
		if (buriedKeys.has(key)) {
			const next = new Set(buriedKeys);
			next.delete(key);
			buriedKeys = next;
		}
		activeTab = 'review';
		resetCardUi(true);
	}

	function toggleScratchpad() {
		showScratchpad = !showScratchpad;
		if (showScratchpad) {
			queueMicrotask(() => scratchpadEl?.focus({ preventScroll: true }));
		}
	}

	function getDrawerBounds(): { min: number; max: number } {
		const dialogH = dialogEl?.clientHeight ?? 640;
		const max = Math.max(220, dialogH - 44);
		const min = Math.min(180, max);
		return { min, max };
	}

	function clampDrawerHeight(px: number): number {
		const { min, max } = getDrawerBounds();
		return Math.round(Math.max(min, Math.min(max, px)));
	}

	function openNotesDrawer(trigger?: HTMLElement | null) {
		if (!currentCard) return;
		lastNotesTriggerEl = trigger ?? (document.activeElement as HTMLElement | null);
		if (drawerHeightPx === null) {
			const dialogH = dialogEl?.clientHeight ?? 620;
			drawerHeightPx = clampDrawerHeight(Math.max(dialogH * 0.62, 320));
		} else {
			drawerHeightPx = clampDrawerHeight(drawerHeightPx);
		}
		showNotes = true;
		queueMicrotask(() => {
			const focusTarget =
				drawerEl?.querySelector<HTMLElement>('textarea') ??
				drawerEl?.querySelector<HTMLElement>('.os-note-btn, .os-drawer-close');
			focusTarget?.focus({ preventScroll: true });
		});
	}

	function closeNotesDrawer() {
		if (!showNotes) return;
		showNotes = false;
		isDraggingDrawer = false;
		queueMicrotask(() => {
			if (lastNotesTriggerEl && dialogEl?.contains(lastNotesTriggerEl)) {
				lastNotesTriggerEl.focus({ preventScroll: true });
			} else if (flipped) {
				answerEl?.focus({ preventScroll: true });
			} else {
				revealBtnEl?.focus({ preventScroll: true });
			}
			lastNotesTriggerEl = null;
		});
	}

	function toggleNotesDrawer(trigger?: HTMLElement | null) {
		if (showNotes) closeNotesDrawer();
		else openNotesDrawer(trigger);
	}

	function announceDrawerHeight(px: number) {
		const dialogH = dialogEl?.clientHeight ?? 640;
		const pct = Math.round((px / dialogH) * 100);
		drawerAnnouncement = `Notes drawer height ${pct}%`;
	}

	function cycleDrawerPreset() {
		const dialogH = dialogEl?.clientHeight ?? 640;
		const half = clampDrawerHeight(dialogH * 0.52);
		const tall = clampDrawerHeight(dialogH * 0.82);
		const compact = clampDrawerHeight(dialogH * 0.34);
		const current = drawerHeightPx ?? half;
		const next = current < half - 20 ? half : current < tall - 20 ? tall : compact;
		drawerHeightPx = next;
		announceDrawerHeight(next);
	}

	function handleDrawerPointerDown(e: PointerEvent) {
		if (e.button !== 0 || !dragHandleEl || !drawerEl) return;
		dragStartY = e.clientY;
		dragStartHeight = drawerEl.getBoundingClientRect().height;
		lastRawDragHeight = dragStartHeight;
		dragMoved = false;
		dragHandleEl.setPointerCapture(e.pointerId);
	}

	function handleDrawerPointerMove(e: PointerEvent) {
		if (!dragHandleEl?.hasPointerCapture(e.pointerId)) return;
		const deltaY = dragStartY - e.clientY;
		if (!dragMoved && Math.abs(deltaY) < 4) return;
		dragMoved = true;
		isDraggingDrawer = true;
		lastRawDragHeight = dragStartHeight + deltaY;
		drawerHeightPx = clampDrawerHeight(lastRawDragHeight);
	}

	function handleDrawerLostCapture() {
		const shouldDismiss = dragMoved && lastRawDragHeight < 115;
		isDraggingDrawer = false;
		if (shouldDismiss) {
			const dialogH = dialogEl?.clientHeight ?? 640;
			drawerHeightPx = clampDrawerHeight(dialogH * 0.52);
			closeNotesDrawer();
		} else if (dragMoved && drawerHeightPx !== null) {
			announceDrawerHeight(drawerHeightPx);
		}
		dragMoved = false;
	}

	function handleDrawerHandleKeydown(e: KeyboardEvent) {
		const { min, max } = getDrawerBounds();
		const current = drawerHeightPx ?? clampDrawerHeight((dialogEl?.clientHeight ?? 640) * 0.52);
		let next: number | null = null;
		if (e.key === 'ArrowUp') next = clampDrawerHeight(current + 28);
		else if (e.key === 'ArrowDown') next = clampDrawerHeight(current - 28);
		else if (e.key === 'Home') next = max;
		else if (e.key === 'End') next = min;
		else if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			cycleDrawerPreset();
			return;
		}
		if (next !== null) {
			e.preventDefault();
			drawerHeightPx = next;
			announceDrawerHeight(next);
		}
	}

	function handleDialogCancel(e: Event) {
		if (showNotes) {
			e.preventDefault();
			closeNotesDrawer();
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (!open) return;
		const target = e.target as HTMLElement | null;
		const tag = target?.tagName;
		if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || target?.isContentEditable) {
			return;
		}

		if (activeTab !== 'review') return;

		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
			if (undoStack.length > 0 && !showNotes) {
				e.preventDefault();
				void undoLast();
			}
			return;
		}

		if (e.metaKey || e.ctrlKey || e.altKey) return;

		const key = e.key.toLowerCase();
		if (showNotes) {
			if (key === 'n') {
				e.preventDefault();
				closeNotesDrawer();
			}
			return;
		}

		if (key === 'z' && undoStack.length > 0) {
			e.preventDefault();
			void undoLast();
			return;
		}

		if (!currentCard) return;

		if (key === 'i') {
			e.preventDefault();
			showInfo = !showInfo;
			return;
		}
		if (key === 't') {
			e.preventDefault();
			toggleScratchpad();
			return;
		}
		if (key === 'n') {
			e.preventDefault();
			toggleNotesDrawer();
			return;
		}
		if (key === 'b' || e.key === '-') {
			e.preventDefault();
			buryCurrent();
			return;
		}
		if (key === 's' || e.key === '@') {
			e.preventDefault();
			void suspendCurrent();
			return;
		}

		const isNativeInteractive =
			target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement;

		if (!flipped) {
			if ((e.code === 'Space' || e.key === 'Enter') && !isNativeInteractive) {
				e.preventDefault();
				revealAnswer();
			}
		} else {
			if (['1', '2', '3', '4'].includes(e.key)) {
				e.preventDefault();
				const idx = Number(e.key) - 1;
				const choice = ratingPreviews[idx];
				if (choice) void gradeCurrent(choice.grade);
			} else if ((e.code === 'Space' || e.key === 'Enter') && !isNativeInteractive) {
				e.preventDefault();
				const goodChoice = ratingPreviews[2];
				void gradeCurrent(goodChoice ? goodChoice.grade : Rating.Good);
			}
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<dialog
	bind:this={dialogEl}
	class="os-dialog os-anki-dialog"
	closedby="any"
	aria-labelledby="os-srs-dialog-title"
	oncancel={handleDialogCancel}
	onclose={handleCloseEvent}
	onpointerdown={handlePointerDown}
	onpointerup={handlePointerUp}
>
	<div class="os-anki-progress" aria-hidden="true">
		<span style={`width:${progressPct}%`}></span>
	</div>

	<div class="os-dialog-head os-anki-head">
		<div class="os-anki-head-left">
			<div class="os-anki-title-row">
				<h1 id="os-srs-dialog-title">Daily Review</h1>
				<span
					class="os-fsrs-pill"
					title="Powered by FSRS (Free Spaced Repetition Scheduler) — intervals adapt to your recall"
				>
					FSRS
				</span>
				<div class="os-anki-counts" aria-label="Due queue breakdown">
					<span
						class="os-anki-count is-new"
						data-active={currentCard?.card.state === State.New}
						title="New cards due"
					>
						{queueCounts.newCount}
					</span>
					<span class="os-anki-count-sep" aria-hidden="true">+</span>
					<span
						class="os-anki-count is-learn"
						data-active={currentCard?.card.state === State.Learning ||
							currentCard?.card.state === State.Relearning}
						title="Learning & relearning cards due"
					>
						{queueCounts.learnCount}
					</span>
					<span class="os-anki-count-sep" aria-hidden="true">+</span>
					<span
						class="os-anki-count is-review"
						data-active={currentCard?.card.state === State.Review}
						title="Review cards due"
					>
						{queueCounts.reviewCount}
					</span>
				</div>
			</div>
			<div class="os-anki-sub">
				<span>Session: {sessionReviewed}</span>
				{#if activeTab === 'review' && currentCard}
					<span aria-hidden="true">·</span>
					<span class="os-anki-timer" title="Time on current card">{formattedTimer}</span>
				{/if}
				{#if buriedKeys.size > 0}
					<span aria-hidden="true">·</span>
					<span>Skipped: {buriedKeys.size}</span>
				{/if}
			</div>
		</div>

		<div class="os-anki-head-actions">
			{#if activeTab === 'review'}
				<button
					type="button"
					class="os-anki-tool-btn"
					disabled={undoStack.length === 0}
					onclick={undoLast}
					title="Undo last action (Z)"
					aria-label="Undo last action"
				>
					Undo
				</button>
				{#if currentCard}
					<button
						type="button"
						class="os-anki-tool-btn"
						aria-pressed={showNotes}
						onclick={(e) => toggleNotesDrawer(e.currentTarget)}
						title="Open notes drawer (N)"
					>
						Notes{existingNote?.markdown.trim() ? ' •' : ''}
					</button>
					<button
						type="button"
						class="os-anki-tool-btn"
						aria-pressed={showInfo}
						onclick={() => (showInfo = !showInfo)}
						title="Toggle FSRS card parameters (I)"
					>
						Info
					</button>
					<button
						type="button"
						class="os-anki-tool-btn"
						onclick={buryCurrent}
						title="Skip card for this session (B)"
					>
						Skip
					</button>
					<button
						type="button"
						class="os-anki-tool-btn"
						onclick={suspendCurrent}
						title="Pause card from Daily Review (S)"
					>
						Pause
					</button>
				{/if}
			{/if}
			<button type="button" class="os-dialog-close" onclick={() => dialogEl?.close()}>Close</button>
		</div>
	</div>

	<div class="os-anki-tablist" role="tablist" aria-label="Daily Review views">
		<button
			bind:this={tabEls.review}
			id="os-tab-review"
			type="button"
			role="tab"
			class="os-anki-tab"
			aria-selected={activeTab === 'review'}
			tabindex={activeTab === 'review' ? 0 : -1}
			onclick={() => switchTab('review')}
			onkeydown={handleTabKeydown}
		>
			Review <span class="os-tab-count">{studyStore.dueCount}</span>
		</button>
		<button
			bind:this={tabEls.deck}
			id="os-tab-deck"
			type="button"
			role="tab"
			class="os-anki-tab"
			aria-selected={activeTab === 'deck'}
			tabindex={activeTab === 'deck' ? 0 : -1}
			onclick={() => switchTab('deck')}
			onkeydown={handleTabKeydown}
		>
			Deck &amp; Packs <span class="os-tab-count">{studyStore.enrolledCount}</span>
		</button>
		<button
			bind:this={tabEls.stats}
			id="os-tab-stats"
			type="button"
			role="tab"
			class="os-anki-tab"
			aria-selected={activeTab === 'stats'}
			tabindex={activeTab === 'stats' ? 0 : -1}
			onclick={() => switchTab('stats')}
			onkeydown={handleTabKeydown}
		>
			Stats &amp; Forecast
		</button>
	</div>

	<div class="os-dialog-body os-anki-body">
		{#if statusFeedback}
			<div class="os-anki-status" role="status" aria-live="polite">{statusFeedback}</div>
		{/if}

		<!-- TAB 1: REVIEW -->
		<div
			role="tabpanel"
			aria-labelledby="os-tab-review"
			hidden={activeTab !== 'review'}
			class="os-tabpanel"
		>
			{#if activeTab === 'review'}
				{#if studyAheadMode && currentCard}
					<div class="os-anki-scope-bar">
						<span class="os-anki-scope-label">
							Study Ahead mode ({reviewQueue.length} left) — schedules update normally
						</span>
						<button type="button" class="os-note-btn" onclick={exitStudyAhead}>
							Exit Study Ahead
						</button>
					</div>
				{:else if !pinnedCardKey && dueCategories.length > 1}
					<div class="os-anki-scope-bar" role="group" aria-label="Filter due cards by topic">
						<button
							type="button"
							class="os-chip"
							aria-pressed={scopeFilter === 'all'}
							onclick={() => (scopeFilter = 'all')}
						>
							All due ({activeDueAll.length})
						</button>
						{#each dueCategories as [cat, count]}
							<button
								type="button"
								class="os-chip"
								aria-pressed={scopeFilter === cat}
								onclick={() => (scopeFilter = cat)}
							>
								{cat} ({count})
							</button>
						{/each}
					</div>
				{/if}

				{#if currentCard}
					{#if !hintDismissed && !flipped}
						<div class="os-anki-hint">
							<span>
								Recall the answer mentally (or press <kbd>T</kbd> for scratchpad), then rate honestly —
								FSRS schedules your next review right before you forget.
							</span>
							<button
								type="button"
								class="os-note-btn"
								onclick={dismissHint}
								aria-label="Dismiss tip"
							>
								Got it
							</button>
						</div>
					{/if}

					{#if showInfo}
						<div class="os-anki-info-bar" aria-label="FSRS card parameters">
							<span>State: <strong>{currentStateLabel}</strong></span>
							<span>Reps: <strong>{currentCard.card.reps}</strong></span>
							<span>Lapses: <strong>{currentCard.card.lapses}</strong></span>
							<span>Recall est: <strong>{retrievabilityPct}%</strong></span>
							<span>Stability: <strong>{currentCard.card.stability.toFixed(1)}d</strong></span>
							<span>Difficulty: <strong>{currentCard.card.difficulty.toFixed(1)}</strong></span>
						</div>
					{/if}

					<div class="os-anki-stage">
						<div class="os-anki-badges">
							<span class="os-anki-badge">{currentCard.category}</span>
							{#if currentCard.priority}
								<span class="os-anki-badge">{currentCard.priority}</span>
							{/if}
							{#if leech}
								<span class="os-anki-badge is-leech">
									Weak spot · {currentCard.card.lapses} lapses
								</span>
							{/if}
							{#if existingNote?.markdown.trim()}
								<span class="os-anki-badge is-note">Has note</span>
							{/if}
						</div>

						<div class="os-anki-front">
							<h2 class="os-anki-question">{currentCard.title}</h2>
							<p class="os-anki-prompt">{currentCard.front}</p>

							{#if currentCard.code}
								<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
								<pre
									class="cr-source-code os-anki-code"
									tabindex="0"
									role="region"
									aria-label="Flashcard code snippet"
								><code class={`hljs language-${codeLang}`}>{@html highlightedCodeHtml}</code></pre>
							{/if}

							{#if !flipped}
								<div class="os-anki-front-tools">
									<button
										type="button"
										class="os-note-btn"
										aria-pressed={showScratchpad}
										onclick={toggleScratchpad}
									>
										{showScratchpad ? 'Hide scratchpad' : 'Type recall attempt (T)'}
									</button>
								</div>
								{#if showScratchpad}
									<label class="os-anki-scratch">
										<span class="os-anki-scratch-label">Mental answer / output / complexity</span>
										<textarea
											bind:this={scratchpadEl}
											class="os-note-textarea"
											rows="2"
											bind:value={scratchpad}
											placeholder="Jot down key points before revealing…"
										></textarea>
									</label>
								{/if}
							{/if}
						</div>

						{#if flipped}
							<hr class="os-anki-divider" />

							<div
								id="os-srs-answer"
								class="os-anki-back"
								bind:this={answerEl}
								tabindex="-1"
								aria-label="Answer"
							>
								{#if scratchpad.trim()}
									<div class="os-anki-attempt">
										<div class="os-anki-section-label">Your Attempt</div>
										<p>{scratchpad}</p>
									</div>
								{/if}

								{#if leech}
									<div class="os-leech-banner">
										<strong>Weak spot ({currentCard.card.lapses} lapses):</strong> Press <kbd>N</kbd>
										to capture the core invariant in your notes or <kbd>S</kbd> to pause this card.
									</div>
								{/if}

								{#if currentCard.output}
									<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
									<pre
										class="os-anki-code"
										tabindex="0"
										role="region"
										aria-label="Expected output or reference code"
									><code class={`hljs language-${codeLang}`}>{@html highlightedOutputHtml}</code></pre>
								{/if}

								<div class="os-anki-answer-box">
									<div class="os-anki-section-label">Model Answer</div>
									<p class="os-anki-answer-text">{currentCard.back}</p>
									{#if currentCard.follow}
										<p class="os-anki-followup">
											<strong>Follow-up:</strong> {currentCard.follow}
										</p>
									{/if}
									{#if currentCard.ref}
										<p class="os-anki-ref">
											<a href={currentCard.ref} target="_blank" rel="noopener noreferrer">
												Reference docs ↗
											</a>
										</p>
									{/if}
								</div>

								{#if existingNoteHtml}
									<div class="os-anki-note-snippet">
										<div class="os-anki-note-snippet-head">
											<span class="os-anki-section-label">Personal Note</span>
											<button
												type="button"
												class="os-note-btn"
												onclick={(e) => openNotesDrawer(e.currentTarget)}
											>
												Edit (N)
											</button>
										</div>
										<div class="os-note-preview">{@html existingNoteHtml}</div>
									</div>
								{:else}
									<div class="os-anki-back-tools">
										<button
											type="button"
											class="os-note-btn"
											onclick={(e) => openNotesDrawer(e.currentTarget)}
										>
											+ Add personal note (N)
										</button>
									</div>
								{/if}
							</div>
						{/if}
					</div>
				{:else}
					<div class="os-anki-done">
						<h2>{sessionReviewed > 0 ? 'Session complete!' : 'All caught up for now!'}</h2>
						<p>
							{#if studyStore.cardsByKey.size === 0}
								Your Daily Review deck is empty. Start with 10 high-yield 80/20 cards, pick a topic
								pack, or click <strong>+ Review</strong> on any question.
							{:else if buriedKeys.size > 0}
								No active due cards left ({buriedKeys.size} skipped for this session across
								{studyStore.cardsByKey.size} enrolled cards).
							{:else}
								You have 0 cards due right now across {studyStore.cardsByKey.size} enrolled cards.
								Next review: <strong>{stats.nextDueText}</strong>.
							{/if}
						</p>

						{#if sessionReviewed > 0}
							<div class="os-anki-summary-grid">
								<div class="os-anki-stat">
									<span>Reviewed</span>
									<strong>{sessionReviewed}</strong>
								</div>
								<div class="os-anki-stat">
									<span>Pass rate</span>
									<strong>{accuracyPct}%</strong>
								</div>
								<div class="os-anki-stat">
									<span>Again / Hard</span>
									<strong>{sessionCounts.again} / {sessionCounts.hard}</strong>
								</div>
								<div class="os-anki-stat">
									<span>Good / Easy</span>
									<strong>{sessionCounts.good} / {sessionCounts.easy}</strong>
								</div>
							</div>
						{/if}

						<div class="os-anki-done-actions">
							{#if buriedKeys.size > 0}
								<button type="button" class="os-pill-btn os-pill-btn--accent" onclick={unburyAll}>
									Review {buriedKeys.size} Skipped Card{buriedKeys.size === 1 ? '' : 's'}
								</button>
							{/if}
							{#if studyAheadPool.length > 0}
								<button
									type="button"
									class="os-pill-btn os-pill-btn--accent"
									onclick={() => startStudyAhead(10)}
								>
									Study Ahead ({Math.min(10, studyAheadPool.length)} cards)
								</button>
							{/if}
							{#if remainingStarterCount > 0}
								<button type="button" class="os-pill-btn" onclick={enrollMore}>
									+ Enroll 10 80/20 Cards
								</button>
							{/if}
							<button type="button" class="os-pill-btn" onclick={() => switchTab('deck', true)}>
								Browse Deck &amp; Packs
							</button>
						</div>
					</div>
				{/if}
			{/if}
		</div>

		<!-- TAB 2: DECK & PACKS -->
		<div
			role="tabpanel"
			aria-labelledby="os-tab-deck"
			hidden={activeTab !== 'deck'}
			class="os-tabpanel"
		>
			{#if activeTab === 'deck'}
				<section class="os-deck-section">
					<div class="os-deck-section-head">
						<h2>Topic Packs</h2>
						<span>1-click add high-yield cards to your Daily Review queue</span>
					</div>
					<div class="os-pack-grid">
						{#each CURATED_PACKS as pack (pack.id)}
							{@const total = pack.candidates.length}
							{@const enrolled = pack.candidates.filter((c) => studyStore.hasCard(c.key)).length}
							{@const remaining = total - enrolled}
							<article class="os-pack-card">
								<div class="os-pack-top">
									<strong>{pack.title}</strong>
									<span class="os-pack-progress">{enrolled}/{total}</span>
								</div>
								<p class="os-pack-sub">{pack.subtitle}</p>
								<div class="os-pack-actions">
									{#if remaining === 0}
										<span class="os-pack-done">✓ All enrolled</span>
									{:else}
										{#if remaining > 10}
											<button
												type="button"
												class="os-note-btn"
												onclick={() => enrollPackBatch(pack, 10)}
											>
												+ Add 10
											</button>
										{/if}
										<button
											type="button"
											class="os-note-btn is-primary"
											onclick={() => enrollPackBatch(pack)}
										>
											+ Add all ({remaining})
										</button>
									{/if}
								</div>
							</article>
						{/each}
					</div>
				</section>

				<section class="os-deck-section">
					<div class="os-deck-section-head">
						<h2>Enrolled Cards ({studyStore.enrolledCount})</h2>
						<span>Search, practice ahead, pause, or resume cards</span>
					</div>

					<div class="os-deck-controls">
						<input
							type="search"
							class="os-input"
							bind:value={deckSearch}
							placeholder="Search enrolled cards by title or topic…"
							aria-label="Search enrolled cards"
						/>
						<div class="os-tag-row" role="group" aria-label="Filter enrolled cards">
							{#each [
								['all', 'All'],
								['due', `Due (${stats.dueNow})`],
								['scheduled', 'Scheduled'],
								['suspended', `Paused (${stats.suspended})`],
								['leech', `Weak (${stats.leechCount})`]
							] as [id, label]}
								<button
									type="button"
									class="os-chip"
									aria-pressed={deckFilter === id}
									onclick={() => {
										deckFilter = id as DeckFilter;
										deckLimit = 40;
									}}
								>
									{label}
								</button>
							{/each}
						</div>
					</div>

					{#if filteredDeckCards.length === 0}
						<div class="os-deck-empty">
							{studyStore.enrolledCount === 0
								? 'No cards enrolled yet. Pick a Topic Pack above or click + Review on any question.'
								: 'No enrolled cards match this filter.'}
						</div>
					{:else}
						<div class="os-deck-list">
							{#each filteredDeckCards.slice(0, deckLimit) as card (card.key)}
								{@const st = getCardStatusInfo(card)}
								{@const ret = Math.round(getCardRetrievability(card) * 100)}
								<div class="os-deck-row">
									<div class="os-deck-row-main">
										<div class="os-deck-row-title">{card.title}</div>
										<div class="os-deck-row-meta">
											<span class="os-anki-badge">{card.category}</span>
											<span class={`os-deck-status is-${st.kind}`}>{st.label}</span>
											{#if card.card.reps > 0}
												<span class="os-deck-stat">
													{ret}% recall · {card.card.reps} rep{card.card.reps === 1 ? '' : 's'}
												</span>
											{/if}
										</div>
									</div>
									<div class="os-deck-row-actions">
										{#if !card.suspended}
											<button
												type="button"
												class="os-note-btn is-primary"
												onclick={() => reviewDeckCard(card.key)}
											>
												Review
											</button>
										{/if}
										<button
											type="button"
											class="os-note-btn"
											onclick={() => studyStore.setCardSuspended(card.key, !card.suspended)}
										>
											{card.suspended ? 'Resume' : 'Pause'}
										</button>
										<button
											type="button"
											class="os-note-btn"
											onclick={() => studyStore.removeCard(card.key)}
											aria-label={`Remove ${card.title} from Daily Review`}
										>
											Remove
										</button>
									</div>
								</div>
							{/each}
						</div>
						{#if filteredDeckCards.length > deckLimit}
							<button
								type="button"
								class="os-note-btn"
								onclick={() => (deckLimit += 40)}
							>
								Show more ({filteredDeckCards.length - deckLimit} remaining)
							</button>
						{/if}
					{/if}
				</section>
			{/if}
		</div>

		<!-- TAB 3: STATS & FORECAST -->
		<div
			role="tabpanel"
			aria-labelledby="os-tab-stats"
			hidden={activeTab !== 'stats'}
			class="os-tabpanel"
		>
			{#if activeTab === 'stats'}
				<div class="os-stats-grid">
					<div class="os-anki-stat">
						<span>Due now</span>
						<strong>{stats.dueNow}</strong>
					</div>
					<div class="os-anki-stat">
						<span>Reviewed today</span>
						<strong>{stats.reviewedToday}</strong>
					</div>
					<div class="os-anki-stat">
						<span>Review streak</span>
						<strong>{stats.streakDays}d</strong>
					</div>
					<div class="os-anki-stat">
						<span>30d pass rate</span>
						<strong>{stats.retention30dPct}%</strong>
					</div>
					<div class="os-anki-stat">
						<span>Mastered (21d+)</span>
						<strong>{stats.masteredCount}</strong>
					</div>
					<div class="os-anki-stat">
						<span>Total enrolled</span>
						<strong>{stats.total}</strong>
					</div>
				</div>

				<section class="os-deck-section">
					<div class="os-deck-section-head">
						<h2>7-Day Review Forecast</h2>
						<span>Next scheduled review: {stats.nextDueText}</span>
					</div>
					<div class="os-forecast-chart" role="list" aria-label="Upcoming 7-day review counts">
						{#each stats.forecast as day (day.dateKey)}
							{@const heightPct = day.count > 0 ? Math.max(12, Math.round((day.count / maxForecastCount) * 100)) : 4}
							<div class="os-forecast-col" role="listitem">
								<span class="os-forecast-val">{day.count}</span>
								<div class="os-forecast-track">
									<div
										class="os-forecast-bar"
										class:is-empty={day.count === 0}
										style={`height:${heightPct}%`}
									></div>
								</div>
								<span class="os-forecast-lbl">{day.label}</span>
							</div>
						{/each}
					</div>
				</section>

				<section class="os-deck-section">
					<div class="os-deck-section-head">
						<h2>Topics in Your Deck</h2>
						<span>Due and mastered breakdown by topic</span>
					</div>
					{#if stats.byCategory.length === 0}
						<div class="os-deck-empty">
							Enroll cards in Deck &amp; Packs or click + Review on any question to see topic stats.
						</div>
					{:else}
						<div class="os-cat-breakdown">
							{#each stats.byCategory as row (row.category)}
								{@const masteredPct = row.total > 0 ? Math.round((row.mastered / row.total) * 100) : 0}
								<div class="os-cat-row">
									<div class="os-cat-head">
										<strong>{row.category}</strong>
										<span>
											{row.due} due · {row.mastered}/{row.total} mastered
										</span>
									</div>
									<div class="os-cat-bar">
										<span style={`width:${masteredPct}%`}></span>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</section>
			{/if}
		</div>
	</div>

	{#if activeTab === 'review' && currentCard}
		<div class="os-anki-footer">
			{#if !flipped}
				<!-- svelte-ignore a11y_autofocus -->
				<button
					bind:this={revealBtnEl}
					id="os-srs-reveal-btn"
					type="button"
					class="os-anki-show-btn"
					autofocus
					onclick={revealAnswer}
				>
					<span>Show Answer</span>
					<kbd class="os-kbd">Space</kbd>
				</button>
			{:else}
				<div class="os-srs-ratings" role="group" aria-label="Rate recall">
					{#each ratingPreviews as p, idx}
						<button
							type="button"
							class="os-rate-btn"
							data-grade={p.grade}
							data-default={p.grade === Rating.Good}
							onclick={() => gradeCurrent(p.grade)}
						>
							<span class="os-rate-ivl">{p.intervalText}</span>
							<span class="os-rate-label">
								<kbd class="os-kbd">{idx + 1}</kbd>
								<strong>{p.label}</strong>
							</span>
							<span class="os-rate-cue">{RATING_CUES[p.grade]}</span>
						</button>
					{/each}
				</div>
			{/if}
			<div class="os-anki-shortcuts" aria-hidden="true">
				<span><kbd>Space</kbd> {flipped ? 'Good' : 'Show'}</span>
				{#if flipped}
					<span><kbd>1–4</kbd> Rate</span>
				{:else}
					<span><kbd>T</kbd> Scratchpad</span>
				{/if}
				<span><kbd>N</kbd> Notes</span>
				<span><kbd>Z</kbd> Undo</span>
				<span><kbd>B</kbd> Skip</span>
				<span><kbd>S</kbd> Pause</span>
				<span><kbd>I</kbd> Info</span>
			</div>
		</div>

		<button
			type="button"
			class="os-notes-scrim"
			data-open={showNotes}
			tabindex="-1"
			inert={!showNotes}
			aria-label="Close notes drawer"
			onclick={closeNotesDrawer}
		></button>

		<section
			bind:this={drawerEl}
			class="os-notes-drawer"
			data-open={showNotes}
			data-dragging={isDraggingDrawer}
			inert={!showNotes}
			aria-label="Personal notes drawer"
			style={drawerHeightPx ? `height:${drawerHeightPx}px` : undefined}
		>
			<button
				bind:this={dragHandleEl}
				type="button"
				class="os-drawer-handle"
				class:is-dragging={isDraggingDrawer}
				aria-label="Resize notes drawer. Drag or use Up and Down arrow keys to adjust height."
				onpointerdown={handleDrawerPointerDown}
				onpointermove={handleDrawerPointerMove}
				onlostpointercapture={handleDrawerLostCapture}
				onkeydown={handleDrawerHandleKeydown}
			>
				<span class="os-drawer-pill" aria-hidden="true"></span>
			</button>

			<div class="os-notes-drawer-head">
				<div class="os-notes-drawer-title">
					<strong>Notes</strong>
					<span>{currentCard.title}</span>
				</div>
				<div class="os-notes-drawer-actions">
					<button
						type="button"
						class="os-note-btn"
						onclick={cycleDrawerPreset}
						title="Cycle drawer height"
					>
						Resize
					</button>
					<button
						type="button"
						class="os-note-btn os-drawer-close"
						onclick={closeNotesDrawer}
						title="Close notes drawer (Esc or N)"
					>
						Done
					</button>
				</div>
			</div>

			<div class="os-notes-drawer-body">
				<NoteEditor
					noteKey={`item:${currentCard.key}`}
					scope="item"
					page={currentCard.page}
					title={currentCard.title}
					compact={false}
				/>
			</div>
			<div class="os-sr-only" aria-live="polite">{drawerAnnouncement}</div>
		</section>
	{/if}
</dialog>
