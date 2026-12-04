<script lang="ts">
	import { onMount } from 'svelte';
	import BackupSyncDialog from '$lib/components/BackupSyncDialog.svelte';
	import EnrollButton from '$lib/components/EnrollButton.svelte';
	import NoteEditor from '$lib/components/NoteEditor.svelte';
	import ReviewDialog from '$lib/components/ReviewDialog.svelte';
	import {
		allQuestions,
		buildStarterDeckCandidates,
		itemByProgressKey,
		moduleKind,
		modules,
		progressKey,
		questionById,
		questionToCardSeed
	} from '$lib/data/interviewQuestions';
	import type { FlattenedQuestion, QuestionItem, QuestionModule, Track } from '$lib/data/types';
	import { studyStore } from '$lib/stores/study.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';
	import '$lib/styles/interview-questions.css';

	const KEY_PROGRESS = 'cr-roadmap-checks-v1';
	const KEY_HISTORY = 'cr-roadmap-activity-v1';
	const KEY_THEME = 'cr-roadmap-theme-v1';
	const KEY_SIDEBAR = 'cr-roadmap-sidebar-v1';
	const QUEUE_KEY = 'cr-roadmap-concept-queue-v1';
	const MAX_ANSWER = 8000;

	const LONG_CATEGORIES = new Set(['python', 'database', 'ai', 'systems']);
	const isDsaCategory = (cat: string) =>
		cat === 'dsa' || cat === 'blind75' || cat === 'neetcode150';
	const diffRank: Record<string, number> = { Easy: 1, Medium: 2, Hard: 3 };
	const listDisplayLabel: Record<string, string> = {
		'MeetAPro FG 300': 'FG 300',
		'Blind 75': 'Blind 75',
		'NeetCode 150': 'NeetCode 150'
	};
	const categoryListName: Record<string, string> = {
		dsa: 'MeetAPro FG 300',
		blind75: 'Blind 75',
		neetcode150: 'NeetCode 150'
	};
	const listSlugToCategory: Record<string, string> = {
		'MeetAPro FG 300': 'dsa',
		'Blind 75': 'blind75',
		'NeetCode 150': 'neetcode150'
	};

	const validProgressKeys = new Set(allQuestions.map((q) => q.pKey));
	const legacyKeyMap = new Map(allQuestions.map((q) => [q.id, q.pKey]));

	const storage = {
		get<T>(key: string, fallback: T): T {
			if (typeof window === 'undefined') return fallback;
			try {
				const v = window.localStorage.getItem(key);
				return v === null ? fallback : (JSON.parse(v) as T);
			} catch {
				return fallback;
			}
		},
		set(key: string, value: unknown): boolean {
			if (typeof window === 'undefined') return false;
			try {
				window.localStorage.setItem(key, JSON.stringify(value));
				syncStore.markChecklistChanged(key);
				return true;
			} catch {
				return false;
			}
		}
	};

	function localDateKey(d = new Date()): string {
		const y = d.getFullYear();
		const m = String(d.getMonth() + 1).padStart(2, '0');
		const day = String(d.getDate()).padStart(2, '0');
		return `${y}-${m}-${day}`;
	}

	// Core reactive state
	let checks = $state<Record<string, boolean>>({});
	let activity = $state<Record<string, string[]>>({});
	let track = $state<Track>('short');
	let category = $state('all');
	let format = $state<'all' | 'theory' | 'concept' | 'output' | 'coding'>('all');
	let priority = $state('all');
	let status = $state<'all' | 'todo' | 'done' | 'notes' | 'due' | 'srs'>('all');
	let search = $state('');
	let dsaDiff = $state('all');
	let dsaTech = $state('all');
	let dsaDs = $state('all');
	let dsaFreq = $state('all');
	let dsaSort = $state('default');

	let openModules = $state<Set<string>>(
		new Set([
			'js-core',
			'machine-essential',
			'dsa-meetapro',
			'b75-arrays-hashing',
			'nc150-arrays-hashing',
			'lt-python',
			'lt-python-theory',
			'lt-python-output',
			'lt-python-practice',
			'lt-database',
			'lt-db-theory',
			'lt-db-output',
			'lt-db-practice',
			'lt-ai',
			'lt-ai-theory',
			'lt-ai-practice',
			'lt-systems',
			'lt-sys-theory',
			'lt-sys-practice'
		])
	);
	let openModuleNotes = $state<Set<string>>(new Set());
	let openQuestions = $state<Set<string>>(new Set());
	let revealed = $state<Set<string>>(new Set());

	let themePreference = $state<'light' | 'dark' | 'system'>('dark');
	let systemDark = $state(true);
	let desktopSidebarCollapsed = $state(false);
	let mobileSidebarOpen = $state(false);
	let isMobile = $state(false);
	let toastMsg = $state('');
	let toastVisible = $state(false);
	let toastTimer: ReturnType<typeof setTimeout> | undefined;

	// Dialogs
	let reviewOpen = $state(false);
	let reviewTab = $state<'review' | 'deck' | 'stats'>('review');
	let reviewFocusKey = $state<string | null>(null);
	let dueBannerDismissed = $state(false);
	let syncOpen = $state(false);

	function openReviewDialog(tab: 'review' | 'deck' | 'stats' = 'review', cardKey: string | null = null) {
		reviewTab = tab;
		reviewFocusKey = cardKey;
		reviewOpen = true;
	}

	async function enrollModule(mod: QuestionModule, items: FlattenedQuestion[]) {
		const added = await studyStore.enrollMany(items.map(questionToCardSeed));
		if (added > 0) {
			showToast(`Added ${added} card${added === 1 ? '' : 's'} from ${mod.name} to Daily Review`);
		} else {
			showToast(`All shown questions in ${mod.name} are already in Daily Review`);
		}
	}

	// Concept queue state
	const queueBank = allQuestions.filter((item) => item.kind === 'concept');
	const queueIds = new Set(queueBank.map((item) => item.id));
	let queueDrafts = $state<Record<string, string>>({});
	let queueSubmitted = $state<Record<string, string>>({});
	let queuePositions = $state<Record<string, string>>({});
	let queueSaveNote = $state('Your draft stays in this browser when local storage is available.');
	let queueSaveTimer: ReturnType<typeof setTimeout> | undefined;

	// Heatmap tooltip state
	let hmTooltip = $state<{
		visible: boolean;
		dateStr: string;
		x: number;
		y: number;
	}>({ visible: false, dateStr: '', x: 0, y: 0 });
	let rootEl: HTMLElement | undefined = $state();
	let scrollEl: HTMLElement | undefined = $state();
	let hmScrollEl: HTMLElement | undefined = $state();
	let menuBtnEl: HTMLButtonElement | undefined = $state();
	let sidebarCloseBtnEl: HTMLButtonElement | undefined = $state();

	const starterCandidates = buildStarterDeckCandidates();

	function loadChecksFromStorage(): Record<string, boolean> {
		const raw = storage.get<Record<string, unknown>>(KEY_PROGRESS, {});
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
		const next: Record<string, boolean> = {};
		for (const [k, v] of Object.entries(raw)) {
			if (v !== true) continue;
			const canonical = validProgressKeys.has(k) ? k : legacyKeyMap.get(k);
			if (canonical && validProgressKeys.has(canonical)) next[canonical] = true;
		}
		return next;
	}

	function loadActivityFromStorage(): Record<string, string[]> {
		const raw = storage.get<Record<string, unknown>>(KEY_HISTORY, {});
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
		const out: Record<string, string[]> = {};
		for (const [date, list] of Object.entries(raw)) {
			if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(list)) continue;
			const seen = new Set<string>();
			const valid: string[] = [];
			for (const k of list) {
				if (typeof k === 'string' && validProgressKeys.has(k) && !seen.has(k)) {
					seen.add(k);
					valid.push(k);
				}
			}
			if (valid.length) out[date] = valid;
		}
		return out;
	}

	function loadAllLocalState() {
		const loadedChecks = loadChecksFromStorage();
		checks = loadedChecks;
		activity = loadActivityFromStorage();

		const savedTheme = storage.get<string>(KEY_THEME, 'dark');
		if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') {
			themePreference = savedTheme;
		}
		desktopSidebarCollapsed = storage.get<boolean>(KEY_SIDEBAR, false) === true;

		const storedQ = storage.get<{
			drafts?: Record<string, string>;
			submitted?: Record<string, string>;
			positions?: Record<string, string>;
		}>(QUEUE_KEY, {});
		const d: Record<string, string> = {};
		const s: Record<string, string> = {};
		const p: Record<string, string> = {};
		for (const item of queueBank) {
			const dr = storedQ?.drafts?.[item.id];
			const sb = storedQ?.submitted?.[item.id];
			if (typeof dr === 'string') d[item.id] = dr.slice(0, MAX_ANSWER);
			if (typeof sb === 'string' && sb.trim()) s[item.id] = sb.slice(0, MAX_ANSWER);
		}
		for (const scope of ['all', 'javascript', 'react']) {
			const id = storedQ?.positions?.[scope];
			if (id === 'summary' || (id && queueIds.has(id))) p[scope] = id;
		}
		queueDrafts = d;
		queueSubmitted = s;
		queuePositions = p;
	}

	onMount(() => {
		loadAllLocalState();
		void studyStore.ensureLoaded().then(async () => {
			// Best UX: seed 10 high-priority 80/20 starter cards once if deck is brand new
			await studyStore.seedStarterDeck(starterCandidates, 10);
		});

		const mqTheme = window.matchMedia?.('(prefers-color-scheme: dark)');
		if (mqTheme) {
			systemDark = mqTheme.matches;
			mqTheme.addEventListener?.('change', (e) => (systemDark = e.matches));
		}

		const mqMob = window.matchMedia?.('(max-width: 768px)');
		if (mqMob) {
			isMobile = mqMob.matches;
			mqMob.addEventListener?.('change', (e) => {
				isMobile = e.matches;
				if (!e.matches) mobileSidebarOpen = false;
			});
		}

		if (hmScrollEl) hmScrollEl.scrollLeft = hmScrollEl.scrollWidth;

		const onStorage = (e: StorageEvent) => {
			if (e.key === KEY_PROGRESS || e.key === KEY_HISTORY) {
				checks = loadChecksFromStorage();
				activity = loadActivityFromStorage();
			}
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				if (hmTooltip.visible) hmTooltip.visible = false;
				if (isMobile && mobileSidebarOpen) closeMobileSidebar(true);
			}
		};
		const onPointerDown = (e: PointerEvent) => {
			if (!hmTooltip.visible) return;
			const target = e.target as Element | null;
			if (!target?.closest('.cr-hm-cell, .cr-hm-tooltip')) {
				hmTooltip.visible = false;
			}
		};
		const onWindowScroll = () => {
			if (hmTooltip.visible) hmTooltip.visible = false;
		};
		const onSyncRestored = () => {
			loadAllLocalState();
		};
		window.addEventListener('storage', onStorage);
		window.addEventListener('os:sync-restored', onSyncRestored);
		window.addEventListener('keydown', onKeyDown);
		window.addEventListener('pointerdown', onPointerDown);
		window.addEventListener('scroll', onWindowScroll, { passive: true });

		// Lightweight integration API preserved
		(window as unknown as { CodingRoadmap: unknown }).CodingRoadmap = {
			mount: () => rootEl,
			setTrack: (next: Track) => chooseTrack(next),
			setTheme: (choice: 'light' | 'dark' | 'system') => setTheme(choice),
			getProgress: () => {
				const uniqueAll = new Set(allQuestions.map((q) => q.pKey));
				const completed = [...uniqueAll].filter((k) => checks[k]).length;
				return { completed, total: uniqueAll.size };
			},
			getActivity: () => ({ ...activity }),
			getExercises: () =>
				allQuestions.map((q) => ({
					id: q.id,
					slug: q.slug || null,
					title: q.title,
					track: q.track,
					category: q.category,
					kind: q.kind,
					priority: q.priority,
					difficulty: q.difficulty,
					stars: q.stars || null,
					tech: q.tech || null,
					ds: q.ds || null,
					completed: isChecked(q)
				}))
		};

		return () => {
			window.removeEventListener('storage', onStorage);
			window.removeEventListener('os:sync-restored', onSyncRestored);
			window.removeEventListener('keydown', onKeyDown);
			window.removeEventListener('pointerdown', onPointerDown);
			window.removeEventListener('scroll', onWindowScroll);
		};
	});

	const resolvedTheme = $derived(
		themePreference === 'system' ? (systemDark ? 'dark' : 'light') : themePreference
	);

	function setTheme(choice: 'light' | 'dark' | 'system') {
		themePreference = choice;
		storage.set(KEY_THEME, choice);
	}

	function showToast(msg: string) {
		toastMsg = msg;
		toastVisible = true;
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => (toastVisible = false), 2300);
	}

	const isChecked = (item: Pick<QuestionItem, 'id' | 'slug'> & { pKey?: string }) =>
		Boolean(checks[item.pKey || progressKey(item)]);

	function recordActivity(pKey: string, completed: boolean) {
		const next = { ...activity };
		for (const [date, list] of Object.entries(next)) {
			const filtered = list.filter((k) => k !== pKey);
			if (filtered.length) next[date] = filtered;
			else delete next[date];
		}
		if (completed) {
			const today = localDateKey();
			next[today] = [...(next[today] || []), pKey];
		}
		activity = next;
		storage.set(KEY_HISTORY, next);
	}

	function setCheck(item: FlattenedQuestion, checked: boolean) {
		const key = item.pKey;
		const next = { ...checks };
		if (checked) next[key] = true;
		else delete next[key];
		checks = next;
		storage.set(KEY_PROGRESS, next);
		recordActivity(key, checked);
		if (checked && item.lists && item.lists.length > 1) {
			showToast(`Synced across ${item.lists.join(' · ')}`);
		}
	}

	function uniqueAllQuestions() {
		const seen = new Set<string>();
		const res: FlattenedQuestion[] = [];
		for (const item of allQuestions) {
			if (seen.has(item.pKey)) continue;
			seen.add(item.pKey);
			res.push(item);
		}
		return res;
	}

	function uniqueTrackQuestions(targetTrack: Track) {
		const seen = new Set<string>();
		const res: FlattenedQuestion[] = [];
		for (const item of allQuestions) {
			if (item.track !== targetTrack || seen.has(item.pKey)) continue;
			seen.add(item.pKey);
			res.push(item);
		}
		return res;
	}

	function listStats(cat: string, targetTrack: Track = 'short') {
		const items = allQuestions.filter((i) => i.track === targetTrack && i.category === cat);
		const done = items.filter(isChecked).length;
		return { done, total: items.length, items };
	}

	const pct = (done: number, total: number) => (total ? Math.round((done / total) * 100) : 0);
	const diffClass = (d: string) =>
		d === 'Easy' ? 'cr-diff--easy' : d === 'Medium' ? 'cr-diff--medium' : d === 'Hard' ? 'cr-diff--hard' : '';

	const isDsaView = $derived(track === 'short' && isDsaCategory(category));
	const isLong = $derived(track === 'long');
	const hasOutputMod = $derived(
		modules.some(
			(m) => m.track === track && (category === 'all' || m.category === category) && moduleKind(m) === 'output'
		)
	);
	const inQueue = $derived(track === 'short' && format === 'concept' && !isDsaView);

	// Sidebar & stat computations
	const overallUnique = uniqueAllQuestions();
	const sidebarDone = $derived(overallUnique.filter(isChecked).length);

	const statItems = $derived.by(() =>
		isDsaView
			? listStats(category).items
			: category !== 'all'
				? allQuestions.filter((item) => item.track === track && item.category === category)
				: uniqueTrackQuestions(track)
	);
	const statDone = $derived(statItems.filter(isChecked).length);
	const statP0Remaining = $derived(
		statItems.filter((item) => item.priority === 'P0' && !isChecked(item)).length
	);
	const statPct = $derived(pct(statDone, statItems.length));

	const dsaEasy = $derived(isDsaView ? statItems.filter((i) => i.difficulty === 'Easy') : []);
	const dsaMed = $derived(isDsaView ? statItems.filter((i) => i.difficulty === 'Medium') : []);
	const dsaHard = $derived(isDsaView ? statItems.filter((i) => i.difficulty === 'Hard') : []);

	// Nav trailing counts
	const shortFrontendCount = allQuestions.filter(
		(i) => i.track === 'short' && !isDsaCategory(i.category)
	).length;
	const navCounts = $derived({
		python: listStats('python', 'long'),
		database: listStats('database', 'long'),
		ai: listStats('ai', 'long'),
		systems: listStats('systems', 'long'),
		blind75: listStats('blind75', 'short'),
		neetcode150: listStats('neetcode150', 'short'),
		dsa: listStats('dsa', 'short')
	});

	// DSA filter options
	const dsaFilterOptions = $derived.by(() => {
		if (!isDsaView) return { techs: [] as [string, number][], dss: [] as [string, number][] };
		const items = listStats(category).items;
		const tc = new Map<string, number>();
		const ds = new Map<string, number>();
		for (const item of items) {
			for (const t of item.tech || []) tc.set(t, (tc.get(t) || 0) + 1);
			for (const d of item.ds || []) ds.set(d, (ds.get(d) || 0) + 1);
		}
		return {
			techs: [...tc.entries()].sort((a, b) => a[0].localeCompare(b[0])),
			dss: [...ds.entries()].sort((a, b) => a[0].localeCompare(b[0]))
		};
	});

	const hasActiveFilters = $derived.by(() => {
		if (search.trim() || status !== 'all') return true;
		if (isDsaView) {
			return (
				dsaDiff !== 'all' ||
				dsaTech !== 'all' ||
				dsaDs !== 'all' ||
				dsaFreq !== 'all' ||
				dsaSort !== 'default'
			);
		}
		return priority !== 'all';
	});

	function matchesFreqFilter(item: QuestionItem): boolean {
		const s = item.stars || 0;
		if (dsaFreq === '5') return s === 5;
		if (dsaFreq === '4+') return s >= 4;
		if (dsaFreq === '3+') return s >= 3;
		if (dsaFreq === '2') return s === 2;
		if (dsaFreq === '1') return s === 1;
		return true;
	}

	function filteredItemsForModule(mod: QuestionModule): FlattenedQuestion[] {
		const dsaMode = isDsaView;
		const s = search.trim().toLowerCase();
		const terms = s ? s.split(/\s+/) : [];

		const matched = mod.items
			.map((item) => ({
				...item,
				moduleId: mod.id,
				track: mod.track,
				category: mod.category,
				kind: moduleKind(mod),
				pKey: progressKey(item)
			}))
			.filter((item) => {
				const noteText = studyStore.getNote(`item:${item.pKey}`)?.markdown ?? '';
				if (status === 'done' && !isChecked(item)) return false;
				if (status === 'todo' && isChecked(item)) return false;
				if (status === 'notes' && !noteText.trim()) return false;
				if (status === 'due' && !studyStore.isDue(item.pKey)) return false;
				if (status === 'srs' && !studyStore.hasCard(item.pKey)) return false;

				if (dsaMode) {
					if (dsaDiff !== 'all' && item.difficulty !== dsaDiff) return false;
					if (dsaTech !== 'all' && !(item.tech || []).includes(dsaTech)) return false;
					if (dsaDs !== 'all' && !(item.ds || []).includes(dsaDs)) return false;
					if (!matchesFreqFilter(item)) return false;
				} else {
					if (priority !== 'all' && item.priority !== priority) return false;
				}

				if (!terms.length) return true;
				const searchable = [
					item.title,
					item.brief,
					item.code,
					item.difficulty,
					noteText,
					...(item.tech || []),
					...(item.ds || []),
					...(item.lists || []),
					...(item.csvTopics || []),
					mod.name,
					mod.description
				]
					.filter(Boolean)
					.join(' ')
					.toLowerCase();
				return terms.every((term) => searchable.includes(term));
			});

		if (!dsaMode || dsaSort === 'default') return matched;
		const copy = [...matched];
		if (dsaSort === 'freq-desc')
			copy.sort((a, b) => (b.stars || 0) - (a.stars || 0) || (b.score || 0) - (a.score || 0));
		else if (dsaSort === 'freq-asc')
			copy.sort((a, b) => (a.stars || 0) - (b.stars || 0) || (a.score || 0) - (b.score || 0));
		else if (dsaSort === 'diff-asc')
			copy.sort(
				(a, b) =>
					(diffRank[a.difficulty] || 0) - (diffRank[b.difficulty] || 0) ||
					(b.score || 0) - (a.score || 0)
			);
		else if (dsaSort === 'diff-desc')
			copy.sort(
				(a, b) =>
					(diffRank[b.difficulty] || 0) - (diffRank[a.difficulty] || 0) ||
					(b.score || 0) - (a.score || 0)
			);
		return copy;
	}

	const visibleRows = $derived.by(() =>
		modules
			.filter(
				(mod) =>
					mod.track === track &&
					(category === 'all' ? !isDsaCategory(mod.category) : mod.category === category) &&
					(format === 'all' || moduleKind(mod) === format)
			)
			.map((mod) => ({ mod, items: filteredItemsForModule(mod) }))
			.filter((row) => row.items.length > 0)
	);

	const totalShown = $derived(visibleRows.reduce((n, r) => n + r.items.length, 0));

	const pageTitleHeading = $derived.by(() => {
		if (isLong) {
			return (
				({
					python: 'Python & FastAPI Interviews',
					database: 'PostgreSQL & Redis Engineering',
					ai: 'Applied AI & RAG Engineering',
					systems: 'System Design & Architecture'
				})[category] || 'Backend & System Design'
			);
		}
		if (isDsaView) {
			return (
				({
					dsa: 'DSA · MeetAPro FG 300',
					blind75: 'Blind 75',
					neetcode150: 'NeetCode 150'
				})[category] || 'DSA'
			);
		}
		return (
			({
				javascript: 'JavaScript Interviews',
				react: 'React Interviews',
				machine: 'Frontend Machine Coding'
			})[category] || 'JavaScript & React Interviews'
		);
	});

	const reviewNote = $derived.by(() => {
		if (isLong && format === 'coding') {
			return 'Solve the practice prompt or design the system first, then reveal the approach.';
		}
		return (
			({
				all: 'Try explaining the rule or predicting the result before revealing the answer.',
				theory: 'Answer aloud, give an example, then compare with the model answer.',
				concept: 'Explain what happens and why. Submit to compare your reasoning. No automatic grading.',
				output: 'Trace the exact log order, error or visible UI before revealing the answer.',
				coding: 'Implement the requirements first, then test edge cases without hints.'
			})[format] || ''
		);
	});

	// Heatmap model (53 weeks)
	const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
	const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
	const heatLevel = (count: number) =>
		count <= 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : count <= 4 ? 3 : 4;

	function formatDateDisplay(dateStr: string): string {
		const [y, m, d] = dateStr.split('-').map(Number);
		const dt = new Date(y, m - 1, d);
		return `${DAYS_SHORT[dt.getDay()]}, ${MONTHS[m - 1]} ${d}, ${y}`;
	}

	const heatmapData = $derived.by(() => {
		const now = new Date();
		const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
		const todayDow = today.getDay();
		const WEEKS = 53;
		const startDate = new Date(
			today.getFullYear(),
			today.getMonth(),
			today.getDate() - ((WEEKS - 1) * 7 + todayDow)
		);

		let totalYear = 0;
		let activeDays = 0;
		const cells: Array<{ empty: boolean; date?: string; level?: number; aria?: string }> = [];
		const monthLabels = new Array<string>(WEEKS).fill('');

		for (let col = 0; col < WEEKS; col++) {
			let colMonthLabel = '';
			for (let row = 0; row < 7; row++) {
				const dt = new Date(
					startDate.getFullYear(),
					startDate.getMonth(),
					startDate.getDate() + col * 7 + row
				);
				if (dt > today) {
					cells.push({ empty: true });
					continue;
				}
				if (dt.getDate() === 1) colMonthLabel = MONTHS[dt.getMonth()];
				else if (col === 0 && row === 0 && dt.getDate() <= 7) colMonthLabel = MONTHS[dt.getMonth()];

				const key = localDateKey(dt);
				const cnt = (activity[key] || []).length;
				if (cnt > 0) {
					totalYear += cnt;
					activeDays++;
				}
				const lvl = heatLevel(cnt);
				cells.push({
					empty: false,
					date: key,
					level: lvl,
					aria: `${formatDateDisplay(key)}: ${cnt} ${cnt === 1 ? 'problem' : 'problems'} solved`
				});
			}
			monthLabels[col] = colMonthLabel;
		}

		let streak = 0;
		const todayKey = localDateKey(today);
		const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
		let cursor: Date | null =
			(activity[todayKey]?.length || 0) > 0
				? today
				: (activity[localDateKey(yesterday)]?.length || 0) > 0
					? yesterday
					: null;
		while (cursor) {
			const k = localDateKey(cursor);
			if ((activity[k]?.length || 0) > 0) {
				streak++;
				cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
			} else {
				break;
			}
		}

		return { WEEKS, totalYear, activeDays, streak, cells, monthLabels };
	});

	function showHmTooltip(cell: HTMLElement, dateStr: string) {
		const rect = cell.getBoundingClientRect();
		const appRect = rootEl?.getBoundingClientRect();
		if (!appRect) return;
		const pad = 8;
		const estW = Math.min(260, window.innerWidth - pad * 2);
		const estH = 120;
		const vx = Math.max(
			pad,
			Math.min(rect.left + rect.width / 2 - estW / 2, window.innerWidth - estW - pad)
		);
		const above = rect.top - estH - 8;
		const vy = above >= pad ? above : Math.min(rect.bottom + 8, window.innerHeight - estH - pad);
		hmTooltip = {
			visible: true,
			dateStr,
			x: Math.round(vx - appRect.left),
			y: Math.round(vy - appRect.top)
		};
	}

	function resetFilters() {
		priority = 'all';
		status = 'all';
		search = '';
		format = 'all';
		dsaDiff = 'all';
		dsaTech = 'all';
		dsaDs = 'all';
		dsaFreq = 'all';
		dsaSort = 'default';
	}

	function chooseTrack(next: Track) {
		track = next;
		category = 'all';
		resetFilters();
		if (scrollEl) scrollEl.scrollTop = 0;
		if (isMobile) window.scrollTo({ top: 0 });
		mobileSidebarOpen = false;
	}

	function selectCategory(nextCat: string, targetTrack: Track) {
		const prevFormat = format;
		track = targetTrack;
		category = nextCat;
		resetFilters();
		if (track === 'short' && ['javascript', 'react', 'all'].includes(category)) {
			format = prevFormat;
		}
		if (format !== 'all' && format !== 'concept') openVisibleModules();
		if (scrollEl) scrollEl.scrollTop = 0;
		if (isMobile) window.scrollTo({ top: 0 });
		mobileSidebarOpen = false;
	}

	function selectFormat(nextFormat: 'all' | 'theory' | 'concept' | 'output' | 'coding') {
		format = nextFormat;
		if (
			['theory', 'output', 'concept'].includes(nextFormat) &&
			(category === 'machine' || isDsaCategory(category))
		) {
			category = 'all';
		}
		if (nextFormat !== 'concept' && (nextFormat !== 'all' || search.trim())) {
			openVisibleModules();
		}
	}

	function openVisibleModules() {
		const next = new Set(openModules);
		for (const { mod } of visibleRows) next.add(mod.id);
		openModules = next;
	}

	function toggleModule(id: string) {
		const next = new Set(openModules);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		openModules = next;
	}

	function toggleModuleNote(id: string) {
		const next = new Set(openModuleNotes);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		openModuleNotes = next;
	}

	function toggleQuestion(id: string) {
		const next = new Set(openQuestions);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		openQuestions = next;
	}

	function jumpToList(targetCat: string, targetSlug: string) {
		track = 'short';
		category = targetCat;
		resetFilters();
		const target = allQuestions.find((i) => i.category === targetCat && i.slug === targetSlug);
		if (target) {
			openModules = new Set([...openModules, target.moduleId]);
			openQuestions = new Set([...openQuestions, target.id]);
			queueMicrotask(() => {
				document
					.getElementById(`cr-q-${target.id}`)
					?.scrollIntoView({ behavior: 'smooth', block: 'center' });
			});
		}
	}

	function practiceNext() {
		const nextItems = visibleRows.flatMap(({ mod, items }) =>
			items.filter((i) => !isChecked(i)).map((i) => ({ ...i, moduleId: mod.id }))
		);
		const next = nextItems.find((i) => i.priority === 'P0') || nextItems[0];
		if (!next) {
			showToast('No unfinished exercises in this view.');
			return;
		}
		if (queueIds.has(next.id)) {
			openQuestionInQueue(next.id);
			return;
		}
		openModules = new Set([...openModules, next.moduleId]);
		openQuestions = new Set([...openQuestions, next.id]);
		const rNext = new Set(revealed);
		rNext.delete(next.id);
		revealed = rNext;
		queueMicrotask(() => {
			document
				.getElementById(`cr-q-${next.id}`)
				?.scrollIntoView({ behavior: 'smooth', block: 'center' });
		});
	}

	function resetAllProgress() {
		if (!window.confirm('Reset all completed exercises in both tracks? This cannot be undone.'))
			return;
		checks = {};
		activity = {};
		storage.set(KEY_PROGRESS, checks);
		storage.set(KEY_HISTORY, activity);
		showToast('Progress reset');
		mobileSidebarOpen = false;
	}

	function downloadMarkdown() {
		const lines = [
			'# Engineering Roadmap — Practice Checklist & Notes',
			'',
			'Exported from os.pawel.in Interview Questions.',
			''
		];
		for (const mod of modules) {
			lines.push(`## ${mod.track === 'short' ? 'Short term' : 'Long term'} — ${mod.name}`, '');
			const modNote = studyStore.getNote(`mod:${mod.id}`)?.markdown?.trim();
			if (modNote) {
				lines.push(`> **Topic Notes:**\n>\n> ${modNote.replace(/\n/g, '\n> ')}`, '');
			}
			for (const item of mod.items) {
				const meta = item.slug ? `${item.difficulty} · ${'★'.repeat(item.stars || 0)}` : item.priority;
				const done = isChecked(item);
				lines.push(`- [${done ? 'x' : ' '}] **${meta}** ${item.title}`);
				const note = studyStore.getNote(`item:${progressKey(item)}`)?.markdown?.trim();
				if (note) {
					lines.push(`  - *Note:* ${note.replace(/\n/g, ' ')}`);
				}
			}
			lines.push('', `Reference: ${mod.ref}`, '');
		}
		const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'engineering-roadmap-checklist.md';
		document.body.append(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
		showToast('Checklist & notes exported as Markdown');
	}

	// Concept Queue helpers
	const queueItems = $derived(
		queueBank.filter((item) => category === 'all' || item.category === category)
	);
	const activeQueueItem = $derived.by(() => {
		if (queuePositions[category] === 'summary') return null;
		return (
			queueItems.find((i) => i.id === queuePositions[category]) ||
			queueItems.find((i) => !queueSubmitted[i.id]) ||
			queueItems[0] ||
			null
		);
	});
	const queueAnsweredCount = $derived(queueItems.filter((i) => Boolean(queueSubmitted[i.id])).length);
	const queueReviewedCount = $derived(queueItems.filter(isChecked).length);

	function storeQueue() {
		return storage.set(QUEUE_KEY, {
			drafts: queueDrafts,
			submitted: queueSubmitted,
			positions: queuePositions
		});
	}

	function openQuestionInQueue(id: string) {
		if (!queueIds.has(id)) return;
		format = 'concept';
		queuePositions = { ...queuePositions, [category]: id };
		storeQueue();
	}

	function updateQueueDraft(id: string, val: string) {
		queueDrafts = { ...queueDrafts, [id]: val.slice(0, MAX_ANSWER) };
		const saved = storeQueue();
		clearTimeout(queueSaveTimer);
		queueSaveTimer = setTimeout(() => {
			queueSaveNote = saved
				? queueSubmitted[id]
					? 'Revision saved as a draft.'
					: 'Draft saved.'
				: 'Draft kept for this session only.';
		}, 350);
	}

	function submitQueueAnswer(e: Event) {
		e.preventDefault();
		if (!activeQueueItem) return;
		const val = (queueDrafts[activeQueueItem.id] ?? queueSubmitted[activeQueueItem.id] ?? '').trim();
		if (!val) {
			queueSaveNote = 'Write an answer before submitting, or skip this question.';
			return;
		}
		const trimmed = val.slice(0, MAX_ANSWER);
		queueSubmitted = { ...queueSubmitted, [activeQueueItem.id]: trimmed };
		queueDrafts = { ...queueDrafts, [activeQueueItem.id]: trimmed };
		queuePositions = { ...queuePositions, [category]: activeQueueItem.id };
		storeQueue();
		queueSaveNote = 'Submitted for self-review. You can edit your answer.';
	}

	function openMobileSidebar() {
		mobileSidebarOpen = true;
		queueMicrotask(() => sidebarCloseBtnEl?.focus({ preventScroll: true }));
	}

	function closeMobileSidebar(restoreFocus = true) {
		if (!mobileSidebarOpen) return;
		mobileSidebarOpen = false;
		if (restoreFocus) {
			queueMicrotask(() => menuBtnEl?.focus({ preventScroll: true }));
		}
	}

	function toggleSidebar() {
		if (isMobile) {
			if (mobileSidebarOpen) closeMobileSidebar(true);
			else openMobileSidebar();
		} else {
			desktopSidebarCollapsed = !desktopSidebarCollapsed;
			storage.set(KEY_SIDEBAR, desktopSidebarCollapsed);
		}
	}

	function runNoteForCategory(cat: string): string {
		return (
			({
				react: 'React · JSX with createRoot and no React Compiler. Follow the stated actions.',
				python: 'Python 3 · Trace execution, output, or bug before revealing.',
				database: 'PostgreSQL · Trace the SQL query result or behavior before revealing.',
				ai: 'Applied AI · Analyze the snippet before revealing.',
				systems: 'System Design · Analyze the scenario before revealing.'
			})[cat] || 'JavaScript · Evaluate as a fresh script in a modern browser.'
		);
	}

	function catIconName(cat: string): string {
		return (
			({
				javascript: 'code',
				react: 'layers',
				machine: 'terminal',
				dsa: 'book',
				blind75: 'target',
				neetcode150: 'layers',
				python: 'code',
				database: 'grid',
				ai: 'activity',
				systems: 'layers'
			})[cat] || 'grid'
		);
	}

	function hostnameOf(urlStr: string, fallback: string): string {
		try {
			return new URL(urlStr).hostname;
		} catch {
			return fallback;
		}
	}

	const jsonLd = `<script type="application/ld+json">${JSON.stringify({
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'WebSite',
				'@id': 'https://os.pawel.in/#website',
				url: 'https://os.pawel.in/',
				name: "Pawel's Trackers Hub",
				inLanguage: 'en'
			},
			{
				'@type': 'ImageObject',
				'@id': 'https://os.pawel.in/interview-questions.html#primaryimage',
				url: 'https://os.pawel.in/assets/og/og-interview-questions.png',
				width: 1200,
				height: 630,
				caption: 'JS, React, DSA, Python & AI Interview Questions'
			},
			{
				'@type': 'BreadcrumbList',
				'@id': 'https://os.pawel.in/interview-questions.html#breadcrumb',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: 'Hub', item: 'https://os.pawel.in/' },
					{
						'@type': 'ListItem',
						position: 2,
						name: 'Interview Questions',
						item: 'https://os.pawel.in/interview-questions.html'
					}
				]
			},
			{
				'@type': 'WebPage',
				'@id': 'https://os.pawel.in/interview-questions.html#webpage',
				url: 'https://os.pawel.in/interview-questions.html',
				name: 'JS, React, DSA, Python & AI Interview Questions | Pawel',
				description:
					'Interactive interview preparation tracker covering JavaScript, React, frontend machine coding, MeetaPro FG300, Blind 75 and NeetCode 150 DSA, Python, FastAPI, PostgreSQL, Redis, Applied AI/RAG, and distributed systems.',
				isPartOf: { '@id': 'https://os.pawel.in/#website' },
				primaryImageOfPage: {
					'@id': 'https://os.pawel.in/interview-questions.html#primaryimage'
				},
				breadcrumb: { '@id': 'https://os.pawel.in/interview-questions.html#breadcrumb' },
				datePublished: '2026-11-25',
				dateModified: '2026-11-30',
				inLanguage: 'en'
			}
		]
	})}<\/script>`;
</script>

<svelte:head>
	<title>JS, React, DSA, Python &amp; AI Interview Questions | Pawel</title>
	<meta
		name="description"
		content="Interactive interview prep for JavaScript, React hooks, machine coding, MeetaPro FG300, Blind 75 &amp; NeetCode 150 DSA, Python, FastAPI, PostgreSQL &amp; RAG — with Markdown notes and FSRS flashcards."
	/>
	<meta name="author" content="Pawel" />
	<meta
		name="robots"
		content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"
	/>
	<meta name="theme-color" content="#09090b" />
	<link rel="canonical" href="https://os.pawel.in/interview-questions.html" />
	<meta property="og:type" content="website" />
	<meta property="og:locale" content="en_US" />
	<meta property="og:site_name" content="Pawel's Trackers Hub" />
	<meta property="og:url" content="https://os.pawel.in/interview-questions.html" />
	<meta property="og:title" content="JS, React, DSA, Python &amp; AI Interview Questions | Pawel" />
	<meta
		property="og:description"
		content="Short-term and long-term 80/20 interview prep across JS, React, machine coding, Blind 75 &amp; NeetCode 150, Python/FastAPI, PostgreSQL, RAG, and system design."
	/>
	<meta property="og:image" content="https://os.pawel.in/assets/og/og-interview-questions.png" />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="JS, React, DSA, Python &amp; AI Interview Questions | Pawel" />
	<meta name="twitter:image" content="https://os.pawel.in/assets/og/og-interview-questions.png" />
	{@html jsonLd}
</svelte:head>

<div
	class="cr-app"
	id="cr-app"
	bind:this={rootEl}
	data-theme={resolvedTheme}
	data-layout="standalone"
	data-sidebar-open={String(isMobile && mobileSidebarOpen)}
	data-sidebar-collapsed={String(!isMobile && desktopSidebarCollapsed)}
>
	<a class="cr-skip-link" href="#cr-title">Skip to main content</a>
	<svg class="cr-svg-defs" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"
		><defs>
			<symbol id="cr-i-code" viewBox="0 0 24 24"
				><path d="m8 17-5-5 5-5m8 0 5 5-5 5m-5 4 2-18" /></symbol
			>
			<symbol id="cr-i-grid" viewBox="0 0 24 24"
				><rect x="3" y="3" width="7" height="7" rx="2" /><rect
					x="14"
					y="3"
					width="7"
					height="7"
					rx="2"
				/><rect x="3" y="14" width="7" height="7" rx="2" /><rect
					x="14"
					y="14"
					width="7"
					height="7"
					rx="2"
				/></symbol
			>
			<symbol id="cr-i-layers" viewBox="0 0 24 24"
				><path d="m12 2 9 5-9 5-9-5 9-5Zm-9 10 9 5 9-5M3 17l9 5 9-5" /></symbol
			>
			<symbol id="cr-i-terminal" viewBox="0 0 24 24"
				><rect x="2" y="3" width="20" height="18" rx="3" /><path d="m6 8 4 4-4 4m7 0h5" /></symbol
			>
			<symbol id="cr-i-book" viewBox="0 0 24 24"
				><path
					d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"
				/></symbol
			>
			<symbol id="cr-i-activity" viewBox="0 0 24 24"
				><path d="M3 12h4l3-8 4 16 3-8h4" /></symbol
			>
			<symbol id="cr-i-chevron" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></symbol>
			<symbol id="cr-i-search" viewBox="0 0 24 24"
				><circle cx="11" cy="11" r="7" /><path d="m16 16 5 5" /></symbol
			>
			<symbol id="cr-i-check" viewBox="0 0 24 24"><path d="m5 12 5 5L20 7" /></symbol>
			<symbol id="cr-i-sidebar" viewBox="0 0 24 24"
				><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></symbol
			>
			<symbol id="cr-i-close" viewBox="0 0 24 24"
				><path d="M18 6 6 18M6 6l12 12" /></symbol
			>
			<symbol id="cr-i-sun" viewBox="0 0 24 24"
				><circle cx="12" cy="12" r="4" /><path
					d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"
				/></symbol
			>
			<symbol id="cr-i-moon" viewBox="0 0 24 24"
				><path d="M20.9 13.1A9 9 0 0 1 10.9 3.1 9 9 0 1 0 20.9 13.1Z" /></symbol
			>
			<symbol id="cr-i-monitor" viewBox="0 0 24 24"
				><rect x="2" y="3" width="20" height="15" rx="3" /><path d="M8 22h8m-4-4v4" /></symbol
			>
			<symbol id="cr-i-export" viewBox="0 0 24 24"
				><path d="M12 16V2m-5 5 5-5 5 5M4 14v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" /></symbol
			>
			<symbol id="cr-i-arrow" viewBox="0 0 24 24"
				><path d="M5 12h14m-6-6 6 6-6 6" /></symbol
			>
			<symbol id="cr-i-external" viewBox="0 0 24 24"
				><path
					d="M14 4h6v6M10 14 20 4M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5"
				/></symbol
			>
			<symbol id="cr-i-target" viewBox="0 0 24 24"
				><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle
					cx="12"
					cy="12"
					r="1"
				/></symbol
			>
			<symbol id="cr-i-reset" viewBox="0 0 24 24"
				><path d="M3 11a9 9 0 1 1 2.6 6.4M3 4v7h7" /></symbol
			>
			<symbol id="cr-i-cards" viewBox="0 0 24 24"
				><rect x="4" y="6" width="14" height="14" rx="2.5" /><path
					d="M8 6V4.5A2.5 2.5 0 0 1 10.5 2H19a2 2 0 0 1 2 2v11.5a2.5 2.5 0 0 1-2.5 2.5H18"
				/></symbol
			>
			<symbol id="cr-i-sync" viewBox="0 0 24 24"
				><path d="M21 12a9 9 0 0 0-15.5-6.3L3 8m0-5v5h5m-5 4a9 9 0 0 0 15.5 6.3L21 16m0 5v-5h-5" /></symbol
			>
		</defs></svg
	>

	<div class="cr-wallpaper" aria-hidden="true"></div>

	<div class="cr-window">
		<div class="cr-chrome">
			<div class="cr-dots" aria-hidden="true">
				<span class="cr-dot cr-dot--red"></span>
				<span class="cr-dot cr-dot--yellow"></span>
				<span class="cr-dot cr-dot--green"></span>
			</div>
			<button
				bind:this={menuBtnEl}
				class="cr-icon-btn cr-menu"
				type="button"
				aria-label={isMobile
					? mobileSidebarOpen
						? 'Hide sidebar'
						: 'Show sidebar'
					: desktopSidebarCollapsed
						? 'Show sidebar'
						: 'Hide sidebar'}
				aria-expanded={isMobile ? mobileSidebarOpen : !desktopSidebarCollapsed}
				aria-controls="cr-sidebar"
				onclick={toggleSidebar}
			>
				<svg class="cr-ico" aria-hidden="true"><use href="#cr-i-sidebar" /></svg>
			</button>
		</div>

		<aside
			class="cr-sidebar"
			id="cr-sidebar"
			role={isMobile ? 'dialog' : undefined}
			aria-modal={isMobile && mobileSidebarOpen ? 'true' : undefined}
			aria-label="Roadmap navigation"
			inert={isMobile && !mobileSidebarOpen}
		>
			<div class="cr-sidebar-scroll">
				<div class="cr-brand">
					<div class="cr-brand-logo">
						<svg class="cr-ico cr-ico--lg"><use href="#cr-i-code" /></svg>
					</div>
					<div class="cr-brand-title">Interview Questions</div>
					<button
						bind:this={sidebarCloseBtnEl}
						type="button"
						class="cr-icon-btn cr-sidebar-close"
						aria-label="Close sidebar"
						onclick={() => closeMobileSidebar(true)}
					>
						<svg class="cr-ico"><use href="#cr-i-close" /></svg>
					</button>
				</div>

				<div class="cr-side-mini">
					<div class="cr-side-mini-title">
						<strong>Overall progress</strong>
						<span>{pct(sidebarDone, overallUnique.length)}%</span>
					</div>
					<div class="cr-progress">
						<span style="width:{pct(sidebarDone, overallUnique.length)}%"></span>
					</div>
					<div class="cr-side-caption">
						{sidebarDone} of {overallUnique.length} unique exercises completed · {studyStore.noteCount} notes
					</div>
					<button type="button" class="cr-side-link" onclick={resetAllProgress}>
						<svg class="cr-ico cr-ico--sm"><use href="#cr-i-reset" /></svg> Reset completed items
					</button>
				</div>

				<div class="cr-side-hub">
					<button
						type="button"
						class="cr-side-pill"
						onclick={() => {
							openReviewDialog('review');
							mobileSidebarOpen = false;
						}}
					>
						Daily Review: <strong>{studyStore.dueCount}</strong>
					</button>
					<button
						type="button"
						class="cr-side-pill"
						onclick={() => {
							syncOpen = true;
							mobileSidebarOpen = false;
						}}
					>
						Backup / Cloud
					</button>
				</div>

				<div class="cr-nav-label">Frontend</div>
				<nav class="cr-nav" aria-label="Frontend interview categories">
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'short' && category === 'all' ? 'page' : undefined}
						onclick={() => selectCategory('all', 'short')}
					>
						<svg class="cr-ico"><use href="#cr-i-grid" /></svg> All frontend
						<span class="cr-trailing">{shortFrontendCount}</span>
					</button>
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'short' && category === 'javascript' ? 'page' : undefined}
						onclick={() => selectCategory('javascript', 'short')}
					>
						<svg class="cr-ico"><use href="#cr-i-code" /></svg> JavaScript
					</button>
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'short' && category === 'react' ? 'page' : undefined}
						onclick={() => selectCategory('react', 'short')}
					>
						<svg class="cr-ico"><use href="#cr-i-layers" /></svg> React
					</button>
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'short' && category === 'machine' ? 'page' : undefined}
						onclick={() => selectCategory('machine', 'short')}
					>
						<svg class="cr-ico"><use href="#cr-i-terminal" /></svg> Machine coding
					</button>
				</nav>

				<div class="cr-nav-label">Backend (80/20 Long-Term)</div>
				<nav class="cr-nav" aria-label="Backend interview categories">
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'long' && category === 'python' ? 'page' : undefined}
						onclick={() => selectCategory('python', 'long')}
					>
						<svg class="cr-ico"><use href="#cr-i-code" /></svg> Python &amp; FastAPI
						<span class="cr-trailing">{navCounts.python.done}/{navCounts.python.total}</span>
					</button>
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'long' && category === 'database' ? 'page' : undefined}
						onclick={() => selectCategory('database', 'long')}
					>
						<svg class="cr-ico"><use href="#cr-i-grid" /></svg> PostgreSQL &amp; Redis
						<span class="cr-trailing">{navCounts.database.done}/{navCounts.database.total}</span>
					</button>
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'long' && category === 'ai' ? 'page' : undefined}
						onclick={() => selectCategory('ai', 'long')}
					>
						<svg class="cr-ico"><use href="#cr-i-activity" /></svg> Applied AI &amp; RAG
						<span class="cr-trailing">{navCounts.ai.done}/{navCounts.ai.total}</span>
					</button>
				</nav>

				<div class="cr-nav-label">DSA</div>
				<nav class="cr-nav" aria-label="DSA problem lists">
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'short' && category === 'blind75' ? 'page' : undefined}
						onclick={() => selectCategory('blind75', 'short')}
					>
						<svg class="cr-ico"><use href="#cr-i-target" /></svg> Blind 75
						<span class="cr-trailing">{navCounts.blind75.done}/{navCounts.blind75.total}</span>
					</button>
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'short' && category === 'neetcode150' ? 'page' : undefined}
						onclick={() => selectCategory('neetcode150', 'short')}
					>
						<svg class="cr-ico"><use href="#cr-i-layers" /></svg> NeetCode 150
						<span class="cr-trailing"
							>{navCounts.neetcode150.done}/{navCounts.neetcode150.total}</span
						>
					</button>
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'short' && category === 'dsa' ? 'page' : undefined}
						onclick={() => selectCategory('dsa', 'short')}
					>
						<svg class="cr-ico"><use href="#cr-i-book" /></svg> MeetAPro FG 300
						<span class="cr-trailing">{navCounts.dsa.done}/{navCounts.dsa.total}</span>
					</button>
				</nav>

				<div class="cr-nav-label">System Design (80/20)</div>
				<nav class="cr-nav" aria-label="System design categories">
					<button
						type="button"
						class="cr-nav-item"
						aria-current={track === 'long' && category === 'systems' ? 'page' : undefined}
						onclick={() => selectCategory('systems', 'long')}
					>
						<svg class="cr-ico"><use href="#cr-i-layers" /></svg> Architecture &amp; scale
						<span class="cr-trailing">{navCounts.systems.done}/{navCounts.systems.total}</span>
					</button>
				</nav>

				<div class="cr-side-foot">
					<a class="cr-nav-item cr-side-back" href="/">
						<svg class="cr-ico cr-ico--sm" aria-hidden="true" viewBox="0 0 24 24"
							><path d="M19 12H5m6 6-6-6 6-6" /></svg
						>
						Go back
					</a>
				</div>
			</div>
		</aside>

		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="cr-scrim" onclick={() => closeMobileSidebar(true)}></div>

		<main class="cr-main">
			<div class="cr-toolbar">
				<div class="cr-toolbar-left">
					<div class="cr-breadcrumb">
						<span>{track === 'short' ? 'Short-Term' : 'Long-Term (80/20)'} /</span>
						{pageTitleHeading}
					</div>
				</div>
				<div class="cr-toolbar-right">
					<button
						type="button"
						class="cr-btn cr-btn--sm cr-btn--review"
						onclick={() => openReviewDialog('review')}
						aria-label={`Daily Review (${studyStore.dueCount} due)`}
						title="Open Daily Review flashcards (powered by FSRS)"
					>
						<svg class="cr-ico cr-ico--sm" aria-hidden="true"><use href="#cr-i-cards" /></svg>
						<span class="cr-btn-label">Daily Review</span>
						<span class="cr-btn-count">({studyStore.dueCount})</span>
					</button>
					<button
						type="button"
						class="cr-btn cr-btn--sm"
						onclick={downloadMarkdown}
						aria-label="Export Checklist and Notes as Markdown"
						title="Export Checklist and Notes as Markdown"
					>
						<svg class="cr-ico cr-ico--sm" aria-hidden="true"><use href="#cr-i-export" /></svg>
						<span class="cr-btn-label">Export .md</span>
					</button>
					<button
						type="button"
						class="cr-btn cr-btn--sm"
						onclick={() => (syncOpen = true)}
						aria-label="Backup & Cloud Sync"
						title="JSON Backup & Cloudflare D1 Sync"
					>
						<svg class="cr-ico cr-ico--sm" aria-hidden="true"><use href="#cr-i-sync" /></svg>
						<span class="cr-btn-label">Sync</span>
					</button>
					<div class="cr-toolbar-divider"></div>
					<div class="cr-theme-toggle" role="group" aria-label="Theme">
						<button
							type="button"
							aria-label="Light theme"
							aria-pressed={themePreference === 'light'}
							onclick={() => setTheme('light')}
						>
							<svg class="cr-ico cr-ico--sm"><use href="#cr-i-sun" /></svg>
						</button>
						<button
							type="button"
							aria-label="Dark theme"
							aria-pressed={themePreference === 'dark'}
							onclick={() => setTheme('dark')}
						>
							<svg class="cr-ico cr-ico--sm"><use href="#cr-i-moon" /></svg>
						</button>
						<button
							type="button"
							aria-label="System theme"
							aria-pressed={themePreference === 'system'}
							onclick={() => setTheme('system')}
						>
							<svg class="cr-ico cr-ico--sm"><use href="#cr-i-monitor" /></svg>
						</button>
					</div>
				</div>
			</div>

			<div
				class="cr-scroll"
				bind:this={scrollEl}
				onscroll={() => (hmTooltip.visible = false)}
			>
				<div class="cr-content">
					<div class="cr-intro">
						<div class="cr-heading-row">
							<h1 class="cr-h1" id="cr-title" tabindex="-1">{pageTitleHeading}</h1>
							{#if !inQueue}
								<button type="button" class="cr-btn cr-btn--primary" onclick={practiceNext}>
									<svg class="cr-ico cr-ico--sm"><use href="#cr-i-arrow" /></svg> Practice next
								</button>
							{/if}
						</div>
					</div>

					{#if studyStore.dueCount > 0 && !dueBannerDismissed}
						<section class="cr-review-banner cr-glass" aria-label="Daily Review reminder">
							<div class="cr-review-banner-copy">
								<strong>
									{studyStore.dueCount} flashcard{studyStore.dueCount === 1 ? '' : 's'} due for Daily Review
								</strong>
								<span>
									~{Math.max(1, Math.ceil(studyStore.dueCount * 0.4))} min · FSRS spaces reviews right before you forget
								</span>
							</div>
							<div class="cr-review-banner-actions">
								<button
									type="button"
									class="cr-btn cr-btn--sm cr-btn--primary"
									onclick={() => openReviewDialog('review')}
								>
									Start Daily Review →
								</button>
								<button
									type="button"
									class="cr-btn cr-btn--sm"
									onclick={() => openReviewDialog('deck')}
								>
									Deck &amp; Packs
								</button>
								<button
									type="button"
									class="cr-icon-btn"
									aria-label="Dismiss Daily Review banner"
									onclick={() => (dueBannerDismissed = true)}
								>
									<svg class="cr-ico cr-ico--sm"><use href="#cr-i-close" /></svg>
								</button>
							</div>
						</section>
					{/if}

					<div class="cr-stats" aria-label="Roadmap progress summary">
						<div class="cr-stat cr-glass">
							<div class="cr-stat-label">
								<svg class="cr-ico cr-ico--sm"><use href="#cr-i-grid" /></svg> Total exercises
							</div>
							<div class="cr-stat-number">{statItems.length}</div>
							<div class="cr-stat-note">
								{isDsaView
									? `Easy ${dsaEasy.filter(isChecked).length}/${dsaEasy.length} · Med ${dsaMed.filter(isChecked).length}/${dsaMed.length} · Hard ${dsaHard.filter(isChecked).length}/${dsaHard.length}`
									: 'Curated interview practice'}
							</div>
						</div>
						<div class="cr-stat cr-glass">
							<div class="cr-stat-label">
								<svg class="cr-ico cr-ico--sm"><use href="#cr-i-check" /></svg> Completed
							</div>
							<div class="cr-stat-number">{statDone}</div>
							<div class="cr-stat-note cr-stat-note--accent">{statPct}% complete</div>
						</div>
						<div class="cr-stat cr-glass">
							<div class="cr-stat-label">
								<svg class="cr-ico cr-ico--sm"><use href="#cr-i-target" /></svg> Essential remaining
							</div>
							<div class="cr-stat-number">{statP0Remaining}</div>
							<div class="cr-stat-note">
								{isDsaView ? '4–5★ high-frequency left' : 'P0 priority questions'}
							</div>
						</div>
						<div class="cr-stat cr-glass">
							<div class="cr-stat-label">
								<svg class="cr-ico cr-ico--sm"><use href="#cr-i-activity" /></svg> Overall completion
							</div>
							<div class="cr-stat-number">{statPct}<small>%</small></div>
							<div class="cr-stat-progress cr-progress">
								<span style="width:{statPct}%"></span>
							</div>
						</div>
					</div>

					<section class="cr-heatmap-card cr-glass" aria-label="Daily practice heatmap">
						<div class="cr-hm-head">
							<div class="cr-hm-summary">
								<span><strong>{heatmapData.totalYear}</strong> solved in the last year</span>
								<span>Streak: <strong>{heatmapData.streak}d</strong></span>
								<span>Active days: <strong>{heatmapData.activeDays}</strong></span>
							</div>
							<div class="cr-hm-legend" aria-hidden="true">
								<span>Less</span>
								<span class="cr-hm-legend-sq" data-level="0"></span>
								<span class="cr-hm-legend-sq" data-level="1"></span>
								<span class="cr-hm-legend-sq" data-level="2"></span>
								<span class="cr-hm-legend-sq" data-level="3"></span>
								<span class="cr-hm-legend-sq" data-level="4"></span>
								<span>More</span>
							</div>
						</div>
						<div class="cr-hm-layout">
							<div class="cr-hm-days" aria-hidden="true">
								<span></span><span>Mon</span><span></span><span>Wed</span><span></span><span
									>Fri</span
								><span></span>
							</div>
							<div
								class="cr-hm-scroll"
								bind:this={hmScrollEl}
								onscroll={() => (hmTooltip.visible = false)}
							>
								<div class="cr-hm-wrap" style="--hm-cols:{heatmapData.WEEKS}">
									<div class="cr-hm-months" aria-hidden="true">
										{#each heatmapData.monthLabels as m}
											<span class="cr-hm-month">{m}</span>
										{/each}
									</div>
									<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
									<!-- svelte-ignore a11y_interactive_supports_focus -->
									<div
										class="cr-hm-grid"
										role="grid"
										aria-label="53-week solve activity"
										onmouseleave={() => (hmTooltip.visible = false)}
									>
										{#each heatmapData.cells as cell}
											{#if cell.empty}
												<span class="cr-hm-cell" data-empty="true" aria-hidden="true"></span>
											{:else}
												<button
													type="button"
													class="cr-hm-cell"
													data-date={cell.date}
													data-level={cell.level}
													aria-label={cell.aria}
													onmouseenter={(e) => cell.date && showHmTooltip(e.currentTarget, cell.date)}
													onfocus={(e) => cell.date && showHmTooltip(e.currentTarget, cell.date)}
													onclick={(e) => cell.date && showHmTooltip(e.currentTarget, cell.date)}
												></button>
											{/if}
										{/each}
									</div>
								</div>
							</div>
						</div>
					</section>

					{#if !isDsaView}
						<div class="cr-format-bar" style="margin-top:20px">
							<div class="cr-segment" role="group" aria-label="Practice format">
								<button
									type="button"
									aria-pressed={format === 'all'}
									onclick={() => selectFormat('all')}
								>
									All
								</button>
								<button
									type="button"
									aria-pressed={format === 'theory'}
									onclick={() => selectFormat('theory')}
								>
									Theory
								</button>
								{#if !isLong}
									<button
										type="button"
										aria-pressed={format === 'concept'}
										onclick={() => selectFormat('concept')}
									>
										Concept queue
									</button>
								{/if}
								{#if !isLong || hasOutputMod}
									<button
										type="button"
										aria-pressed={format === 'output'}
										onclick={() => selectFormat('output')}
									>
										Predict output
									</button>
								{/if}
								<button
									type="button"
									aria-pressed={format === 'coding'}
									onclick={() => selectFormat('coding')}
								>
									{isLong ? 'Practice' : 'Coding'}
								</button>
							</div>
							<div class="cr-review-note">{reviewNote}</div>
						</div>
					{/if}

					{#if !inQueue}
						<search class="cr-filters">
							<label class="cr-search">
								<svg class="cr-ico"><use href="#cr-i-search" /></svg>
								<input
									type="search"
									bind:value={search}
									placeholder="Search questions, topics, and your notes…"
									aria-label="Search exercises and notes"
									autocomplete="off"
									oninput={() => {
										if (search.trim()) openVisibleModules();
									}}
								/>
							</label>

							{#if !isDsaView}
								<select class="cr-select" bind:value={priority} aria-label="Filter priority">
									<option value="all">All priorities</option>
									<option value="P0">P0 · Essential</option>
									<option value="P1">P1 · Important</option>
									<option value="P2">P2 · Advanced</option>
								</select>
							{:else}
								<select
									class="cr-select"
									bind:value={dsaDiff}
									aria-label="Filter difficulty"
									onchange={() => {
										if (dsaDiff !== 'all') openVisibleModules();
									}}
								>
									<option value="all">All difficulties</option>
									<option value="Easy">Easy</option>
									<option value="Medium">Medium</option>
									<option value="Hard">Hard</option>
								</select>
								<select
									class="cr-select"
									bind:value={dsaTech}
									aria-label="Filter technique or algorithm"
									onchange={() => {
										if (dsaTech !== 'all') openVisibleModules();
									}}
								>
									<option value="all">All techniques / algos</option>
									{#each dsaFilterOptions.techs as [name, count]}
										<option value={name}>{name} ({count})</option>
									{/each}
								</select>
								<select
									class="cr-select"
									bind:value={dsaDs}
									aria-label="Filter data structure"
									onchange={() => {
										if (dsaDs !== 'all') openVisibleModules();
									}}
								>
									<option value="all">All data structures</option>
									{#each dsaFilterOptions.dss as [name, count]}
										<option value={name}>{name} ({count})</option>
									{/each}
								</select>
								<select
									class="cr-select"
									bind:value={dsaFreq}
									aria-label="Filter interview frequency"
									onchange={() => {
										if (dsaFreq !== 'all') openVisibleModules();
									}}
								>
									<option value="all">All frequencies</option>
									<option value="5">★★★★★ (5★ Very high)</option>
									<option value="4+">★★★★+ (4–5★ High)</option>
									<option value="3+">★★★+ (3–5★ Medium+)</option>
									<option value="2">★★ (2★ Low-Med)</option>
									<option value="1">★ (1★ Niche)</option>
								</select>
								<select class="cr-select" bind:value={dsaSort} aria-label="Sort problems">
									<option value="default">Default order</option>
									<option value="freq-desc">Frequency (High → Low)</option>
									<option value="freq-asc">Frequency (Low → High)</option>
									<option value="diff-asc">Difficulty (Easy → Hard)</option>
									<option value="diff-desc">Difficulty (Hard → Easy)</option>
								</select>
							{/if}

							<select class="cr-select" bind:value={status} aria-label="Filter completion status">
								<option value="all">All status</option>
								<option value="todo">To do</option>
								<option value="done">Completed</option>
								<option value="notes">Has notes</option>
								<option value="due">Due for review</option>
								<option value="srs">In Daily Review</option>
							</select>

							{#if hasActiveFilters}
								<button type="button" class="cr-btn cr-btn--sm" onclick={resetFilters}>
									Reset filters
								</button>
							{/if}
							<span class="cr-filter-note" aria-live="polite">
								{totalShown} {totalShown === 1 ? 'exercise' : 'exercises'} shown
							</span>
						</search>

						<div class="cr-module-stack" aria-label="Coding modules">
							{#if visibleRows.length === 0}
								<div class="cr-empty cr-glass">
									<div class="cr-empty-icon">
										<svg class="cr-ico"><use href="#cr-i-search" /></svg>
									</div>
									<h3>No exercises found</h3>
									<p>Try a different keyword, technique, data structure, difficulty, or status filter.</p>
									<button type="button" class="cr-btn" onclick={resetFilters}>Clear filters</button>
								</div>
							{:else}
								{#each visibleRows as { mod, items }}
									{@const total = mod.items.length}
									{@const done = mod.items.filter(isChecked).length}
									{@const expanded = openModules.has(mod.id)}
									{@const modNoteOpen = openModuleNotes.has(mod.id)}
									{@const modHasNote = studyStore.hasNote(`mod:${mod.id}`)}
									{@const modInSrsCount = items.filter((i) => studyStore.hasCard(i.pKey)).length}
									{@const modAllInSrs = items.length > 0 && modInSrsCount === items.length}
									{@const activeListName = categoryListName[mod.category]}
									<article class="cr-module">
										<div class="cr-module-header">
											<div class="cr-module-icon">
												<svg class="cr-ico"><use href={`#cr-i-${catIconName(mod.category)}`} /></svg>
											</div>
											<div class="cr-module-labels">
												<h2 class="cr-module-name">{mod.name}</h2>
												<div class="cr-module-desc">{mod.description}</div>
											</div>
											<button
												type="button"
												class="cr-note-btn"
												class:cr-note-btn--filled={modAllInSrs}
												onclick={() => enrollModule(mod, items)}
												title="Add all visible questions in this module to Daily Review"
											>
												{modAllInSrs
													? `✓ Review (${modInSrsCount}/${items.length})`
													: `+ Review (${items.length - modInSrsCount})`}
											</button>
											<button
												type="button"
												class="cr-note-btn"
												class:cr-note-btn--filled={modHasNote}
												aria-expanded={modNoteOpen}
												onclick={() => toggleModuleNote(mod.id)}
											>
												{modHasNote ? 'Topic Notes •' : 'Topic Notes'}
											</button>
											<div class="cr-module-progress">
												<div class="cr-module-count">{done}/{total} done</div>
												<div class="cr-progress">
													<span style="width:{pct(done, total)}%"></span>
												</div>
											</div>
											<button
												type="button"
												class="cr-icon-btn"
												aria-expanded={expanded}
												aria-label={`${expanded ? 'Collapse' : 'Expand'} ${mod.name}`}
												onclick={() => toggleModule(mod.id)}
											>
												<svg class="cr-ico"><use href="#cr-i-chevron" /></svg>
											</button>
										</div>

										{#if modNoteOpen}
											<div class="cr-mod-notes">
												<NoteEditor
													noteKey={`mod:${mod.id}`}
													scope="module"
													page="interview-questions"
													title={`${mod.name} — Topic Cheat Sheet`}
													compact={true}
												/>
											</div>
										{/if}

										{#if expanded}
											<div class="cr-question-list">
												{#each items as item (item.id)}
													{@const completed = isChecked(item)}
													{@const isDsa = Boolean(item.slug)}
													{@const isOpen = openQuestions.has(item.id)}
													{@const itemNoteKey = `item:${item.pKey}`}
													{@const hasNote = studyStore.hasNote(itemNoteKey)}

													<div class="cr-question" id={`cr-q-${item.id}`} data-open={isOpen}>
														<div class="cr-question-row">
															{#if mod.kind === 'concept'}
																<span
																	class="cr-checkbox"
																	role="img"
																	aria-label={completed ? 'Reviewed' : 'Concept question'}
																>
																	<svg class="cr-ico cr-ico--sm"
																		><use href={`#cr-i-${completed ? 'check' : 'book'}`} /></svg
																	>
																</span>
															{:else}
																<label class="cr-checkbox">
																	<input
																		type="checkbox"
																		checked={completed}
																		aria-label={`Mark ${item.title} completed`}
																		onchange={(e) => setCheck(item, e.currentTarget.checked)}
																	/>
																	<span class="cr-check-ui"
																		><svg class="cr-ico"><use href="#cr-i-check" /></svg></span
																	>
																</label>
															{/if}

															{#if isDsa}
																<a
																	class="cr-question-main cr-question-link"
																	href={item.ref}
																	target="_blank"
																	rel="noopener noreferrer"
																>
																	<span class="cr-q-head">
																		<span class="cr-q-title" class:cr-completed={completed}
																			>{item.title}</span
																		>
																		{#if (item.tech?.length || 0) + (item.ds?.length || 0) > 0}
																			<span class="cr-q-sub">
																				{[...(item.tech || []), ...(item.ds || [])].join(' · ')}
																			</span>
																		{/if}
																	</span>
																	<span class="cr-q-meta">
																		{#each (item.lists || []).filter((n) => n !== activeListName) as name}
																			<span class="cr-tag cr-tag--list" title={`Also in ${name}`}>
																				{listDisplayLabel[name] || name}
																			</span>
																		{/each}
																		<span class={`cr-tag ${diffClass(item.difficulty)}`}
																			>{item.difficulty}</span
																		>
																		{#if item.stars}
																			<span
																				class="cr-stars"
																				title={`Frequency ${item.stars}/5 · ${item.freqSummary || ''}`}
																			>
																				<span class="cr-stars-on">{'★'.repeat(item.stars)}</span>
																				<span class="cr-stars-off">{'★'.repeat(5 - item.stars)}</span>
																			</span>
																		{/if}
																	</span>
																</a>
																<div class="cr-row-actions">
																	<EnrollButton
																		seed={questionToCardSeed(item)}
																		onOpenReview={(k) => openReviewDialog('review', k)}
																		onToggled={(added) =>
																			showToast(added ? 'Added to Daily Review' : 'Removed from Daily Review')}
																	/>
																	<button
																		type="button"
																		class="cr-note-btn"
																		class:cr-note-btn--filled={hasNote}
																		aria-expanded={isOpen}
																		onclick={() => toggleQuestion(item.id)}
																	>
																		{hasNote ? 'Note •' : 'Note'}
																	</button>
																</div>
															{:else}
																<button
																	type="button"
																	class="cr-question-main"
																	aria-expanded={isOpen}
																	aria-controls={`cr-detail-${item.id}`}
																	onclick={() => toggleQuestion(item.id)}
																>
																	<span class="cr-q-title" class:cr-completed={completed}
																		>{item.title}</span
																	>
																	<span class="cr-q-meta">
																		{#if hasNote}
																			<span class="cr-note-btn cr-note-btn--filled">Note</span>
																		{/if}
																		<span class="cr-tag" class:cr-tag--p0={item.priority === 'P0'}
																			>{item.priority}</span
																		>
																		<span class={`cr-tag ${diffClass(item.difficulty)}`}
																			>{item.difficulty}</span
																		>
																	</span>
																	<span class="cr-q-chevron">
																		<svg class="cr-ico cr-ico--sm"><use href="#cr-i-chevron" /></svg>
																	</span>
																</button>
																<div class="cr-row-actions">
																	<EnrollButton
																		seed={questionToCardSeed(item)}
																		onOpenReview={(k) => openReviewDialog('review', k)}
																		onToggled={(added) =>
																			showToast(added ? 'Added to Daily Review' : 'Removed from Daily Review')}
																	/>
																</div>
															{/if}
														</div>

														{#if isOpen}
															<div class="cr-q-details" id={`cr-detail-${item.id}`}>
																{#if mod.kind === 'concept'}
																	<p>{item.brief}</p>
																	<div class="cr-q-details-bottom">
																		<button
																			type="button"
																			class="cr-btn"
																			onclick={() => openQuestionInQueue(item.id)}
																		>
																			Answer in queue
																		</button>
																	</div>
																{:else if isDsa}
																	<div class="cr-dsa-meta-grid">
																		<div class="cr-dsa-meta-row">
																			<span class="cr-dsa-meta-label">Technique / Algo</span>
																			{#each item.tech || [] as t}
																				<span class="cr-tag">{t}</span>
																			{/each}
																		</div>
																		<div class="cr-dsa-meta-row">
																			<span class="cr-dsa-meta-label">Data Structure</span>
																			{#if item.ds && item.ds.length}
																				{#each item.ds as d}
																					<span class="cr-tag">{d}</span>
																				{/each}
																			{:else}
																				<span class="cr-tag cr-tag--topic">Scalar / Bits</span>
																			{/if}
																		</div>
																		<div class="cr-dsa-meta-row">
																			<span class="cr-dsa-meta-label"
																				>Frequency ({item.stars}/5★)</span
																			>
																			<span>{item.freqSummary}</span>
																		</div>
																		{#if item.csvTopics}
																			<div class="cr-dsa-meta-row">
																				<span class="cr-dsa-meta-label">FG 300 Topics</span>
																				<span>{item.csvTopics.join(', ')}</span>
																			</div>
																		{/if}
																		<div class="cr-dsa-meta-row">
																			<span class="cr-dsa-meta-label">Universal Lists</span>
																			{#each item.lists || [] as name}
																				<button
																					type="button"
																					class="cr-list-pill"
																					onclick={() =>
																						item.slug &&
																						jumpToList(listSlugToCategory[name] || 'dsa', item.slug)}
																				>
																					{name}
																					<svg class="cr-ico cr-ico--sm"
																						><use href="#cr-i-arrow" /></svg
																					>
																				</button>
																			{/each}
																		</div>
																	</div>
																	<div class="cr-q-details-bottom">
																		<span class="cr-ref-caption">Problem link</span>
																		<a
																			class="cr-ref-link"
																			href={item.ref}
																			target="_blank"
																			rel="noopener noreferrer"
																		>
																			Solve on LeetCode
																			<svg class="cr-ico cr-ico--sm"
																				><use href="#cr-i-external" /></svg
																			>
																		</a>
																	</div>
																{:else}
																	<p>{item.brief}</p>
																	{#if item.code}
																		<p class="cr-ref-caption">{runNoteForCategory(mod.category)}</p>
																		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
																		<pre
																			class="cr-source-code"
																			tabindex="0"
																			role="region"
																			aria-label="Quiz code"><code>{item.code}</code></pre>
																	{/if}
																	{#if item.answer}
																		<details
																			class="cr-answer"
																			open={revealed.has(item.id)}
																			ontoggle={(e) => {
																				const next = new Set(revealed);
																				if (e.currentTarget.open) next.add(item.id);
																				else next.delete(item.id);
																				revealed = next;
																			}}
																		>
																			<summary
																				>{item.code && item.output
																					? 'Reveal output and explanation'
																					: 'Reveal model answer'}</summary
																			>
																			<div class="cr-answer-body">
																				{#if item.output}
																					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
																					<pre
																						class="cr-source-code"
																						tabindex="0"
																						role="region"
																						aria-label="Expected output or reference snippet"><code
																							>{item.output}</code
																						></pre>
																				{/if}
																				<p>{item.answer}</p>
																				{#if item.follow}
																					<p class="cr-follow">
																						<strong>Follow-up</strong> · {item.follow}
																					</p>
																				{/if}
																			</div>
																		</details>
																	{/if}
																	<div class="cr-q-details-bottom">
																		<span class="cr-ref-caption">Suggested reference</span>
																		<a
																			class="cr-ref-link"
																			href={item.ref || mod.ref}
																			target="_blank"
																			rel="noopener noreferrer"
																		>
																			{item.ref
																				? hostnameOf(item.ref, mod.refLabel)
																				: mod.refLabel}
																			<svg class="cr-ico cr-ico--sm"
																				><use href="#cr-i-external" /></svg
																			>
																		</a>
																		{#if item.related}
																			<a
																				class="cr-ref-link"
																				href={item.related}
																				target="_blank"
																				rel="noopener noreferrer"
																			>
																				Related BFE.dev quiz
																				<svg class="cr-ico cr-ico--sm"
																					><use href="#cr-i-external" /></svg
																				>
																			</a>
																		{/if}
																	</div>
																{/if}

																<NoteEditor
																	noteKey={itemNoteKey}
																	scope="item"
																	page="interview-questions"
																	title={item.title}
																	cardSeed={questionToCardSeed(item)}
																	compact={true}
																/>
															</div>
														{/if}
													</div>
												{/each}
											</div>
											<div class="cr-module-footer">
												<svg class="cr-ico cr-ico--sm"><use href="#cr-i-book" /></svg>
												<span>Reference:</span>
												<a href={mod.ref} target="_blank" rel="noopener noreferrer">{mod.refLabel}</a>
												<svg class="cr-ico cr-ico--sm"><use href="#cr-i-external" /></svg>
											</div>
										{/if}
									</article>
								{/each}
							{/if}
						</div>
					{:else}
						<section class="cr-queue cr-glass" aria-label="Concept practice queue">
							<div class="cr-queue-header">
								<p class="cr-queue-count">
									{queueAnsweredCount} of {queueItems.length} answered · {queueReviewedCount} reviewed
								</p>
							</div>
							<div
								class="cr-progress"
								role="progressbar"
								aria-label="Concept questions answered"
								aria-valuemin={0}
								aria-valuemax={queueItems.length}
								aria-valuenow={queueAnsweredCount}
							>
								<span style="width:{pct(queueAnsweredCount, queueItems.length)}%"></span>
							</div>

							{#if !activeQueueItem}
								<h2 tabindex="-1">
									{queueAnsweredCount === queueItems.length
										? 'Round complete'
										: 'End of the queue'}
								</h2>
								<p class="cr-queue-prompt">
									{queueAnsweredCount === queueItems.length
										? 'You answered every question in this queue. You can still review or revise any answer.'
										: 'Skipped questions are still unanswered. Go back to them or revisit your earlier answers.'}
								</p>
								<div class="cr-queue-actions">
									{#if queueAnsweredCount < queueItems.length}
										<button
											type="button"
											class="cr-btn cr-btn--primary"
											onclick={() => {
												const first = queueItems.find((i) => !queueSubmitted[i.id]);
												if (first) {
													queuePositions = { ...queuePositions, [category]: first.id };
													storeQueue();
												}
											}}
										>
											Go to first unanswered
										</button>
									{/if}
									<button
										type="button"
										class="cr-btn"
										onclick={() => {
											if (queueItems[0]) {
												queuePositions = { ...queuePositions, [category]: queueItems[0].id };
												storeQueue();
											}
										}}
									>
										Back to first question
									</button>
								</div>
							{:else}
								{@const qIdx = queueItems.indexOf(activeQueueItem)}
								{@const submitted = Boolean(queueSubmitted[activeQueueItem.id])}
								{@const draft =
									queueDrafts[activeQueueItem.id] ?? queueSubmitted[activeQueueItem.id] ?? ''}
								<div class="cr-queue-meta">
									<span class="cr-tag"
										>{activeQueueItem.category === 'react' ? 'React' : 'JavaScript'}</span
									>
									<span
										class="cr-tag"
										class:cr-tag--p0={activeQueueItem.priority === 'P0'}
										>{activeQueueItem.priority}</span
									>
									<span class="cr-queue-count"
										>Question {qIdx + 1} of {queueItems.length}</span
									>
								</div>
								<h2 tabindex="-1">{activeQueueItem.title}</h2>
								<p class="cr-queue-prompt">{activeQueueItem.brief}</p>
								<form onsubmit={submitQueueAnswer}>
									<label for="cr-queue-answer">Your answer</label>
									<textarea
										id="cr-queue-answer"
										rows="5"
										maxlength={MAX_ANSWER}
										value={draft}
										placeholder="Explain what happens, why it happens, and how you would fix it."
										oninput={(e) => updateQueueDraft(activeQueueItem.id, e.currentTarget.value)}
									></textarea>
									<p class="cr-queue-save-status" role="status">{queueSaveNote}</p>
									<div class="cr-queue-actions">
										<button type="submit" class="cr-btn cr-btn--primary">
											{submitted ? 'Save revised answer' : 'Submit & compare'}
										</button>
									</div>
								</form>

								{#if submitted}
									<section class="cr-queue-feedback">
										<h3>Compare with a model answer</h3>
										<p>{activeQueueItem.answer}</p>
										{#if activeQueueItem.points?.length}
											<strong>What a strong answer covers</strong>
											<ul>
												{#each activeQueueItem.points as point}
													<li>{point}</li>
												{/each}
											</ul>
										{/if}
										{#if activeQueueItem.follow}
											<p><strong>Follow-up</strong> · {activeQueueItem.follow}</p>
										{/if}
										<div class="cr-queue-actions">
											{#if activeQueueItem.ref}
												<a
													class="cr-ref-link"
													href={activeQueueItem.ref}
													rel="noopener noreferrer"
													target="_blank"
												>
													Read the reference
													<svg class="cr-ico cr-ico--sm"><use href="#cr-i-external" /></svg>
												</a>
											{/if}
											<button
												type="button"
												class="cr-btn"
												aria-pressed={isChecked(activeQueueItem)}
												onclick={() => setCheck(activeQueueItem, !isChecked(activeQueueItem))}
											>
												{isChecked(activeQueueItem) ? 'Reviewed · undo' : 'Mark reviewed'}
											</button>
											<EnrollButton
												seed={questionToCardSeed(activeQueueItem)}
												compact={false}
												onOpenReview={(k) => openReviewDialog('review', k)}
												onToggled={(added) =>
													showToast(added ? 'Added to Daily Review' : 'Removed from Daily Review')}
											/>
										</div>
										<NoteEditor
											noteKey={`item:${activeQueueItem.pKey}`}
											scope="item"
											page="interview-questions"
											title={activeQueueItem.title}
											cardSeed={questionToCardSeed(activeQueueItem)}
											compact={true}
										/>
									</section>
								{/if}

								<div class="cr-queue-actions cr-queue-nav">
									<button
										type="button"
										class="cr-btn"
										disabled={qIdx === 0}
										onclick={() => {
											const prev = queueItems[qIdx - 1];
											if (prev) {
												queuePositions = { ...queuePositions, [category]: prev.id };
												storeQueue();
											}
										}}
									>
										Previous
									</button>
									<button
										type="button"
										class="cr-btn"
										onclick={() => {
											const nextId = queueItems[qIdx + 1]?.id || 'summary';
											queuePositions = { ...queuePositions, [category]: nextId };
											storeQueue();
										}}
									>
										{submitted
											? qIdx === queueItems.length - 1
												? 'View summary'
												: 'Next question'
											: qIdx === queueItems.length - 1
												? 'Skip to summary'
												: 'Skip for now'}
									</button>
								</div>
							{/if}
						</section>
					{/if}

					<section class="cr-tech-overview">
						<h2 id="cr-tech-heading">Technologies &amp; Interview Topics Covered</h2>
						<p>
							Switch between the short-term interview track and long-term 80/20 engineering depth
							track to practice JavaScript internals, React rendering and hooks, timed frontend
							machine coding UI challenges, MeetaPro FG300, Blind 75 &amp; NeetCode 150 DSA
							patterns, Python &amp; FastAPI APIs, PostgreSQL query optimization &amp; MVCC, Redis
							caching, Applied AI RAG pipelines &amp; evaluations, and distributed system design.
						</p>
						<div class="cr-tech-tags">
							<span class="cr-tag">JavaScript &amp; Event Loop</span>
							<span class="cr-tag">React Hooks &amp; Reconciliation</span>
							<span class="cr-tag">Machine Coding UI LLD</span>
							<span class="cr-tag">DSA · MeetaPro FG300</span>
							<span class="cr-tag">Blind 75</span>
							<span class="cr-tag">NeetCode 150</span>
							<span class="cr-tag">Python &amp; FastAPI</span>
							<span class="cr-tag">PostgreSQL &amp; EXPLAIN ANALYZE</span>
							<span class="cr-tag">Redis Caching</span>
							<span class="cr-tag">Applied AI, LLMs &amp; RAG</span>
							<span class="cr-tag">System Design &amp; SLOs</span>
						</div>
					</section>

					<footer class="cr-bottom-info">
						<span
							>Progress &amp; notes save locally (localStorage + IndexedDB). Optional Google/GitHub Cloudflare D1 sync
							available in Backup / Sync.</span
						>
						<nav class="cr-bottom-links" aria-label="Footer">
							<a href="/">All Trackers</a>
							<a href="/ai-product-engineer.html">AI Engineer</a>
							<a href="/backend.html">Backend Stack</a>
							<a href="/auth.html">Auth Mastery</a>
							<a href="/workout.html" data-sveltekit-reload>Workout</a>
						</nav>
					</footer>
				</div>
			</div>
		</main>
	</div>

	{#if hmTooltip.visible}
		{@const keys = activity[hmTooltip.dateStr] || []}
		<div
			class="cr-hm-tooltip"
			role="tooltip"
			style={`left:${hmTooltip.x}px;top:${hmTooltip.y}px;`}
		>
			<div class="cr-hm-tt-head">
				<span>
					{keys.length === 0
						? 'No problems solved'
						: `${keys.length} ${keys.length === 1 ? 'problem' : 'problems'} solved`}
				</span>
				<span class="cr-hm-tt-date">{formatDateDisplay(hmTooltip.dateStr)}</span>
			</div>
			{#if keys.length > 0}
				<ul class="cr-hm-tt-list">
					{#each keys.slice(0, 8) as k}
						{@const it = itemByProgressKey.get(k)}
						<li class="cr-hm-tt-item">
							<span class="cr-hm-tt-name">{it ? it.title : k}</span>
							{#if it}
								<span class="cr-hm-tt-meta">
									{it.stars ? `${it.difficulty} · ${it.stars}★` : it.difficulty}
								</span>
							{/if}
						</li>
					{/each}
					{#if keys.length > 8}
						<li class="cr-hm-tt-more">+{keys.length - 8} more</li>
					{/if}
				</ul>
			{/if}
		</div>
	{/if}

	<div class="cr-toast" data-visible={toastVisible} role="status" aria-live="polite">
		{toastMsg}
	</div>
</div>

<ReviewDialog
	open={reviewOpen}
	onClose={() => (reviewOpen = false)}
	{starterCandidates}
	initialTab={reviewTab}
	focusCardKey={reviewFocusKey}
	onReviewed={(key) => recordActivity(key, true)}
/>
<BackupSyncDialog
	open={syncOpen}
	onClose={() => (syncOpen = false)}
	onRestored={loadAllLocalState}
/>
