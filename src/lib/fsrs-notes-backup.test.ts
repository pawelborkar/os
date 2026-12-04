import { describe, expect, it } from 'vitest';
import {
	applyCardReview,
	createNewSrsCard,
	isCardDue,
	isCardLeech,
	previewCardRatings,
	Rating,
	sortDueCards
} from '$lib/srs/fsrs';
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
import { resolveCardMerge, resolveNoteMerge } from '$lib/sync/d1Sync';
import {
	buildGitHubAuthorizeUrl,
	getGistWebUrl,
	pickLatestSyncGist,
	stripOAuthParamsFromUrl,
	validateOAuthState
} from '$lib/sync/githubGist';
import { highlightCode, highlightMarkdownSource } from '$lib/markdown/highlight';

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
});

describe('GitHub OAuth & Gist Sync Helpers', () => {
	it('builds authorize URL with gist scope and cleans OAuth callback params', () => {
		const authUrl = new URL(
			buildGitHubAuthorizeUrl({
				clientId: 'Iv1.testclient',
				state: 'abc-123',
				redirectUri: 'https://os.pawel.in/'
			})
		);
		expect(authUrl.origin + authUrl.pathname).toBe('https://github.com/login/oauth/authorize');
		expect(authUrl.searchParams.get('client_id')).toBe('Iv1.testclient');
		expect(authUrl.searchParams.get('scope')).toBe('gist');
		expect(authUrl.searchParams.get('state')).toBe('abc-123');
		expect(authUrl.searchParams.get('redirect_uri')).toBe('https://os.pawel.in/');

		const cleaned = stripOAuthParamsFromUrl(
			'https://os.pawel.in/?code=gh_code&state=abc-123&tab=python#notes'
		);
		expect(cleaned).toBe('/?tab=python#notes');
		expect(getGistWebUrl('gist-42')).toBe('https://gist.github.com/gist-42');
	});

	it('validates stored OAuth state, expiry, and safe returnTo paths', () => {
		const now = 1_700_000_000_000;
		const validStored = JSON.stringify({
			state: 'nonce-1',
			returnTo: '/interview-questions.html#dp',
			createdAt: now - 5_000
		});

		expect(validateOAuthState(validStored, 'nonce-1', now)).toEqual({
			valid: true,
			returnTo: '/interview-questions.html#dp'
		});
		expect(validateOAuthState(validStored, 'wrong-nonce', now)).toMatchObject({
			valid: false
		});
		expect(validateOAuthState(validStored, 'nonce-1', now + 15 * 60 * 1000)).toMatchObject({
			valid: false
		});
		expect(validateOAuthState(null, 'nonce-1', now)).toMatchObject({
			valid: false,
			returnTo: '/'
		});

		const unsafeRedirect = JSON.stringify({
			state: 'nonce-2',
			returnTo: 'https://evil.example/',
			createdAt: now - 1_000
		});
		expect(validateOAuthState(unsafeRedirect, 'nonce-2', now)).toEqual({
			valid: true,
			returnTo: '/'
		});

		const protocolRelativeRedirect = JSON.stringify({
			state: 'nonce-3',
			returnTo: '//evil.example/path',
			createdAt: now - 1_000
		});
		expect(validateOAuthState(protocolRelativeRedirect, 'nonce-3', now)).toEqual({
			valid: true,
			returnTo: '/'
		});
	});

	it('picks the most recently updated matching sync gist when duplicates exist', () => {
		const picked = pickLatestSyncGist([
			{
				id: 'other-gist',
				files: { 'notes.txt': {} },
				updated_at: '2026-12-04T01:00:00Z'
			},
			{
				id: 'older-sync',
				files: { 'os-pawel-study-sync.json': {} },
				updated_at: '2026-12-01T10:00:00Z'
			},
			{
				id: 'newer-sync',
				files: { 'os-pawel-study-sync.json': {} },
				updated_at: '2026-12-03T18:00:00Z'
			}
		]);
		expect(picked?.id).toBe('newer-sync');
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
