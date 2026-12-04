import { describe, expect, it } from 'vitest';
import {
	applyCardReview,
	computeReviewStats,
	createNewSrsCard,
	getCardStatusInfo,
	inferCodeLanguage,
	isCardDue,
	isCardLeech,
	previewCardRatings,
	Rating,
	sortDueCards,
	sortStudyAheadCards
} from '$lib/srs/fsrs';
import { CURATED_PACKS } from '$lib/srs/packs';
import { studyStore } from '$lib/stores/study.svelte';
import { deserializeFsrsCard, serializeFsrsCard } from '$lib/db/dexie';
import {
	allQuestions,
	buildStarterDeckCandidates,
	modules,
	progressKey
} from '$lib/data/interviewQuestions';
import {
	buildAnkiTsvExport,
	buildNotesMarkdownExport,
	isValidSnapshot,
	mergeLocalStorageKey
} from '$lib/sync/backup';
import {
	buildOAuthStartUrl,
	parseAuthCallbackUrl,
	resolveCardMerge,
	resolveNoteMerge
} from '$lib/sync/d1Sync';
import {
	detectCodeLanguage,
	detectNoteLanguage,
	highlightCode,
	highlightMarkdownSource,
	highlightNoteSource
} from '$lib/markdown/highlight';
import { renderNotePreview } from '$lib/markdown/render';

describe('FSRS Spaced Repetition Engine', () => {
	const baseInput = {
		key: 'lp-gil',
		page: 'interview-questions',
		category: 'python',
		title: 'GIL, threads, multiprocessing and asyncio',
		front: 'Compare threading, multiprocessing, and asyncio under CPython GIL.',
		back: 'GIL limits one thread to executing Python bytecode at a time.'
	};

	it('creates a new card immediately due with 4 rating previews', () => {
		const now = new Date('2026-11-30T10:00:00Z');
		const card = createNewSrsCard(baseInput, now);
		expect(isCardDue(card, now)).toBe(true);
		expect(isCardLeech(card)).toBe(false);

		const previews = previewCardRatings(card, now);
		expect(previews).toHaveLength(4);
		expect(previews.map((p) => p.label)).toEqual(['Again', 'Hard', 'Good', 'Easy']);
		expect(previews[0].intervalText).toBeTruthy();
	});

	it('advances card due date and logs review on Good rating', () => {
		const now = new Date('2026-11-30T10:00:00Z');
		const card = createNewSrsCard(baseInput, now);
		const { updatedCard, revlog } = applyCardReview(card, Rating.Good, now);

		expect(updatedCard.card.reps).toBe(1);
		expect(new Date(updatedCard.card.due).getTime()).toBeGreaterThan(now.getTime());
		expect(revlog.rating).toBe(Rating.Good);
		expect(revlog.key).toBe('lp-gil');
	});

	it('detects leech when lapses reach 3 and serializes/deserializes cleanly', () => {
		const now = new Date('2026-11-30T10:00:00Z');
		const card = createNewSrsCard(baseInput, now);
		card.card.lapses = 3;
		expect(isCardLeech(card)).toBe(true);

		const roundTripped = serializeFsrsCard(deserializeFsrsCard(card.card));
		expect(roundTripped.due).toBe(card.card.due);
		expect(roundTripped.lapses).toBe(3);
	});

	it('sorts reviewed/overdue cards ahead of brand-new cards', () => {
		const now = new Date('2026-11-30T10:00:00Z');
		const newCard = createNewSrsCard({ ...baseInput, key: 'new-1' }, now);
		const reviewedBase = createNewSrsCard({ ...baseInput, key: 'rev-1' }, new Date('2026-11-01T10:00:00Z'));
		const { updatedCard } = applyCardReview(reviewedBase, Rating.Good, new Date('2026-11-01T10:00:00Z'));
		updatedCard.card.due = new Date('2026-11-29T10:00:00Z').toISOString();

		const sorted = sortDueCards([newCard, updatedCard], now);
		expect(sorted.map((c) => c.key)).toEqual(['rev-1', 'new-1']);
	});

	it('supports review with undo and suspending/unsuspending cards in studyStore', async () => {
		await studyStore.enrollCard({ ...baseInput, key: 'undo-test-1' });
		expect(studyStore.isDue('undo-test-1')).toBe(true);

		const res = await studyStore.reviewCardWithUndo('undo-test-1', Rating.Good);
		expect(res).not.toBeNull();
		expect(studyStore.cardsByKey.get('undo-test-1')?.card.reps).toBe(1);
		expect(studyStore.isDue('undo-test-1')).toBe(false);

		await studyStore.undoReview(res!.undoEntry);
		expect(studyStore.cardsByKey.get('undo-test-1')?.card.reps).toBe(0);
		expect(studyStore.isDue('undo-test-1')).toBe(true);

		const susp = await studyStore.setCardSuspended('undo-test-1', true);
		expect(susp).not.toBeNull();
		expect(studyStore.cardsByKey.get('undo-test-1')?.suspended).toBe(true);
		expect(studyStore.isDue('undo-test-1')).toBe(false);

		await studyStore.undoReview(susp!.undoEntry);
		expect(studyStore.cardsByKey.get('undo-test-1')?.suspended).toBe(false);
		expect(studyStore.isDue('undo-test-1')).toBe(true);
	});

	it('computes review stats, 7-day forecast, study-ahead sorting, and pack enrollment', async () => {
		const now = new Date('2026-12-04T12:00:00Z');
		const tomorrow = new Date('2026-12-05T12:00:00Z');
		const c1 = createNewSrsCard({ ...baseInput, key: 'stats-1' }, now);
		const c2Base = createNewSrsCard({ ...baseInput, key: 'stats-2', category: 'database' }, now);
		const { updatedCard: c2, revlog: r2 } = applyCardReview(c2Base, Rating.Good, now);
		c2.card.due = tomorrow.toISOString();
		c2.card.stability = 25;

		const stats = computeReviewStats([c1, c2], [{ ...r2, reviewAt: now.getTime() }], now);
		expect(stats.total).toBe(2);
		expect(stats.dueNow).toBe(1);
		expect(stats.masteredCount).toBe(1);
		expect(stats.reviewedToday).toBe(1);
		expect(stats.streakDays).toBe(1);
		expect(stats.retention30dPct).toBe(100);
		expect(stats.forecast).toHaveLength(7);
		expect(stats.forecast[0].count).toBe(1);
		expect(stats.forecast[1].count).toBe(1);

		expect(getCardStatusInfo(c1, now).kind).toBe('new');
		expect(getCardStatusInfo(c2, now).kind).toBe('scheduled');
		expect(sortStudyAheadCards([c1, c2], now).map((c) => c.key)).toEqual(['stats-2']);
		expect(inferCodeLanguage('python')).toBe('python');
		expect(inferCodeLanguage('PostgreSQL & Redis')).toBe('sql');

		expect(CURATED_PACKS.length).toBeGreaterThanOrEqual(8);
		for (const pack of CURATED_PACKS) {
			expect(pack.candidates.length).toBeGreaterThan(0);
			const keys = pack.candidates.map((c) => c.key);
			expect(new Set(keys).size).toBe(keys.length);
		}

		const packRes = await studyStore.enrollPack(
			[
				{ ...baseInput, key: 'pack-a' },
				{ ...baseInput, key: 'pack-b' }
			],
			10
		);
		expect(packRes).toEqual({ added: 2, total: 2 });
		const manyAdded = await studyStore.enrollMany([
			{ ...baseInput, key: 'pack-b' },
			{ ...baseInput, key: 'pack-c' }
		]);
		expect(manyAdded).toBe(1);
	});
});

describe('Interview Questions Dataset & 80/20 Long-Term Expansion', () => {
	it('contains all 67 modules and 773 items with unique question IDs', () => {
		expect(modules.length).toBe(67);
		expect(allQuestions.length).toBe(773);

		const ids = allQuestions.map((q) => q.id);
		expect(new Set(ids).size).toBe(ids.length);

		const longTerm = allQuestions.filter((q) => q.track === 'long');
		expect(longTerm.length).toBe(95);
	});

	it('produces deduplicated 80/20 starter deck candidates with lc:<slug> keys', () => {
		const candidates = buildStarterDeckCandidates();
		expect(candidates.length).toBeGreaterThan(50);
		const keys = candidates.map((c) => c.key);
		expect(new Set(keys).size).toBe(keys.length);
		expect(progressKey({ id: 'mp-two-sum', slug: 'two-sum' })).toBe('lc:two-sum');
	});
});

describe('Backup, Markdown & Anki TSV Exports', () => {
	it('validates snapshot structure and generates Markdown & Anki TSV exports', () => {
		const now = Date.now();
		const note = {
			key: 'item:lp-gil',
			scope: 'item' as const,
			page: 'interview-questions',
			title: 'GIL vs asyncio',
			markdown: 'Use `asyncio` for I/O, `multiprocessing` for CPU.',
			tags: ['asked'],
			createdAt: now,
			updatedAt: now
		};
		const card = createNewSrsCard({
			key: 'lp-gil',
			page: 'interview-questions',
			category: 'python',
			title: 'GIL vs asyncio',
			front: 'Compare GIL and asyncio',
			back: 'GIL serializes Python bytecode per process.',
			priority: 'P0'
		});

		const md = buildNotesMarkdownExport([note]);
		expect(md).toContain('## interview-questions');
		expect(md).toContain('### GIL vs asyncio');
		expect(md).toContain('#asked');

		const tsv = buildAnkiTsvExport([card], new Map([[note.key, note]]));
		expect(tsv).toContain('GIL vs asyncio');
		expect(tsv).toContain('<b>My Notes:</b>');

		expect(
			isValidSnapshot({
				version: 2,
				exportedAt: now,
				localStorage: {},
				notes: [note],
				cards: [card],
				revlogs: []
			})
		).toBe(true);
		expect(isValidSnapshot({ version: 1 })).toBe(false);
	});

	it('highlights code blocks and Markdown source with Highlight.js tokens', () => {
		const py = highlightCode('def solve(n: int) -> int:\n    return n', 'py');
		expect(py.language).toBe('python');
		expect(py.html).toContain('hljs-keyword');

		const md = highlightMarkdownSource('# Title\n\n```js\nconst x = 1;\n```');
		expect(md).toContain('hljs-section');
		expect(md).toContain('hljs-keyword');
		expect(md.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')).toBe(
			'# Title\n\n```js\nconst x = 1;\n```'
		);

		const escaped = highlightMarkdownSource('<img src=x onerror=alert(1)>');
		expect(escaped).not.toContain('<img');
		expect(escaped).toContain('&lt;<span class="hljs-name">img</span>');
	});

	it('auto-detects and highlights unlabeled code blocks and raw code notes without false positives on prose', () => {
		// Unlabeled fenced code block in highlightCode + highlightMarkdownSource
		const autoSql = highlightCode('SELECT id, email FROM users WHERE active = true;');
		expect(autoSql.language).toBe('sql');
		expect(autoSql.autoDetected).toBe(true);
		expect(autoSql.html).toContain('hljs-keyword');

		const explicitPlain = highlightCode('SELECT id FROM users', 'plaintext');
		expect(explicitPlain.language).toBe('plaintext');
		expect(explicitPlain.autoDetected).toBe(false);

		const mdUnlabeledFence = highlightMarkdownSource('# Query\n\n```\ndef solve(n):\n    return n * 2\n```');
		expect(mdUnlabeledFence).toContain('hljs-section');
		expect(mdUnlabeledFence).toContain('hljs-keyword');

		// Prose and Markdown notes must remain Markdown (no false code positives)
		expect(detectNoteLanguage('Remember to check edge cases: empty array, negative numbers.').language).toBe(
			'markdown'
		);
		expect(detectNoteLanguage('Use asyncio for I/O, multiprocessing for CPU.').language).toBe('markdown');
		expect(
			detectNoteLanguage('# Two Sum\n- Use a **hash map** for `O(n)` lookup.\n- Watch duplicates.').language
		).toBe('markdown');

		// Raw pasted code in NoteEditor is auto-detected accurately
		expect(detectNoteLanguage('def two_sum(nums: list[int], target: int) -> list[int]:\n    return []').language).toBe(
			'python'
		);
		expect(detectNoteLanguage('interface User {\n  id: string;\n  role: "admin" | "user";\n}').language).toBe(
			'typescript'
		);
		expect(detectNoteLanguage('const x = 1;\nconsole.log(x);').language).toBe('javascript');
		expect(detectNoteLanguage('{"model": "gpt-4o", "stream": true}').language).toBe('json');
		expect(detectNoteLanguage('#!/usr/bin/env bash\nset -euo pipefail\ncurl -s https://example.com | jq .').language).toBe(
			'bash'
		);
		expect(detectNoteLanguage('package main\nimport "fmt"\nfunc main() {\n\tfmt.Println("hi")\n}').language).toBe(
			'go'
		);
		expect(detectNoteLanguage('fn main() {\n    let mut v = vec![1, 2, 3];\n    println!("{:?}", v);\n}').language).toBe(
			'rust'
		);
		expect(detectNoteLanguage('services:\n  api:\n    image: node:22-alpine\n    ports:\n      - "3000:3000"').language).toBe(
			'yaml'
		);

		// Whole-note highlightNoteSource preserves exact 1:1 character correspondence
		const rawPy = 'def solve(n: int) -> int:\n    return n\n';
		const highlightedNote = highlightNoteSource(rawPy, 'auto');
		expect(highlightedNote.language).toBe('python');
		expect(highlightedNote.autoDetected).toBe(true);
		expect(highlightedNote.html).toContain('hljs-keyword');
		expect(highlightedNote.html.endsWith('\n ')).toBe(true);
		expect(
			highlightedNote.html
				.slice(0, -1)
				.replace(/<[^>]+>/g, '')
				.replace(/&gt;/g, '>')
				.replace(/&lt;/g, '<')
				.replace(/&amp;/g, '&')
		).toBe(rawPy);

		// Preview rendering for auto-detected code and unlabeled code blocks
		expect(renderNotePreview('SELECT id FROM users;', 'sql')).toContain('language-sql');
		expect(detectCodeLanguage('query GetUser($id: ID!) {\n  user(id: $id) {\n    id\n  }\n}')).toBe(
			'graphql'
		);
	});
});

describe('OAuth URL & Callback Query Helpers', () => {
	it('builds safe OAuth start URLs for Google and GitHub', () => {
		expect(buildOAuthStartUrl('google', '/interview-questions.html#dp')).toBe(
			'/api/auth/google?returnTo=%2Finterview-questions.html%23dp'
		);
		expect(buildOAuthStartUrl('github', 'https://evil.example/')).toBe(
			'/api/auth/github?returnTo=%2F'
		);
		expect(buildOAuthStartUrl('google', '//evil.example/path')).toBe(
			'/api/auth/google?returnTo=%2F'
		);
	});

	it('parses auth_ok and auth_error callback query params and preserves other params', () => {
		expect(
			parseAuthCallbackUrl('https://prepin.pawel.in/interview-questions?tab=python&auth_ok=google#dp')
		).toEqual({
			notice: { status: 'ok', provider: 'google' },
			cleanedRelativeUrl: '/interview-questions?tab=python#dp'
		});

		expect(
			parseAuthCallbackUrl('https://prepin.pawel.in/?auth_error=Sign-in+cancelled')
		).toEqual({
			notice: { status: 'error', message: 'Sign-in cancelled' },
			cleanedRelativeUrl: '/'
		});

		expect(parseAuthCallbackUrl('https://prepin.pawel.in/backend?week=2')).toEqual({
			notice: null,
			cleanedRelativeUrl: '/backend?week=2'
		});
	});
});

describe('D1 Delta Sync & Tombstone Resolution', () => {
	it('resolves note LWW updates and deletion tombstones accurately', () => {
		const localNote = {
			key: 'item:lp-gil',
			scope: 'item' as const,
			page: 'interview-questions',
			markdown: 'Local draft',
			tags: [],
			createdAt: 1000,
			updatedAt: 2000
		};

		// Newer remote update wins
		expect(
			resolveNoteMerge(localNote, undefined, {
				key: 'item:lp-gil',
				record: { ...localNote, markdown: 'Remote newer', updatedAt: 3000 },
				updatedAt: 3000,
				deletedAt: null
			})
		).toMatchObject({ action: 'put', record: { markdown: 'Remote newer' } });

		// Newer remote tombstone deletes local note
		expect(
			resolveNoteMerge(localNote, undefined, {
				key: 'item:lp-gil',
				record: null,
				updatedAt: 3500,
				deletedAt: 3500
			})
		).toEqual({ action: 'delete', deletedAt: 3500 });

		// Stale remote tombstone does not overwrite newer local edit
		expect(
			resolveNoteMerge(localNote, undefined, {
				key: 'item:lp-gil',
				record: null,
				updatedAt: 1500,
				deletedAt: 1500
			})
		).toEqual({ action: 'noop' });

		// Local tombstone newer than incoming note blocks resurrection
		expect(
			resolveNoteMerge(undefined, 4000, {
				key: 'item:lp-gil',
				record: { ...localNote, updatedAt: 3000 },
				updatedAt: 3000,
				deletedAt: null
			})
		).toEqual({ action: 'noop' });
	});

	it('resolves card updates/tombstones and merges checklist maps cleanly', () => {
		const card = createNewSrsCard({
			key: 'lp-gil',
			page: 'interview-questions',
			category: 'python',
			title: 'GIL',
			front: 'Front',
			back: 'Back'
		});
		card.updatedAt = 2000;

		expect(
			resolveCardMerge(card, undefined, {
				key: 'lp-gil',
				record: null,
				updatedAt: 2500,
				deletedAt: 2500
			})
		).toEqual({ action: 'delete', deletedAt: 2500 });

		const mergedChecks = mergeLocalStorageKey(
			'cr-roadmap-checks-v1',
			{ 'lc:two-sum': true },
			{ 'lc:valid-anagram': true }
		);
		expect(mergedChecks).toEqual({
			'lc:two-sum': true,
			'lc:valid-anagram': true
		});
	});
});
