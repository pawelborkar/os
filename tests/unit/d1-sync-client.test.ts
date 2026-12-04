import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	applyD1Delta,
	clearD1SyncState,
	clearLegacyGistStorage,
	fetchAuthSession,
	getD1LastSyncAt,
	getD1SyncSeq,
	hasPendingD1Changes,
	loadDirtyTracker,
	loadTombstones,
	markCardChanged,
	markKvChanged,
	markNoteChanged,
	markRevlogAdded,
	readLegacyGitHubToken,
	saveD1SyncSeq,
	SyncAuthError,
	syncWithD1
} from '$lib/sync/d1Sync';

function createMemoryStorage() {
	const map = new Map<string, string>();
	return {
		getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
		setItem: (k: string, v: string) => {
			map.set(k, String(v));
		},
		removeItem: (k: string) => {
			map.delete(k);
		},
		clear: () => map.clear()
	};
}

describe('Client D1 Sync Tracker & Network Flow', () => {
	const origWindow = globalThis.window;
	const origFetch = globalThis.fetch;

	beforeEach(() => {
		const localStorage = createMemoryStorage();
		const sessionStorage = createMemoryStorage();
		Object.defineProperty(globalThis, 'window', {
			configurable: true,
			value: {
				localStorage,
				sessionStorage,
				location: { href: 'https://prepin.pawel.in/' },
				history: { state: null, replaceState: vi.fn() }
			}
		});
	});

	afterEach(() => {
		Object.defineProperty(globalThis, 'window', {
			configurable: true,
			value: origWindow
		});
		globalThis.fetch = origFetch;
		vi.restoreAllMocks();
	});

	it('tracks dirty notes, cards, revlogs, kv, and tombstones across delete and recreate', () => {
		expect(hasPendingD1Changes()).toBe(false);

		markNoteChanged('item:lp-gil');
		markCardChanged('lp-gil', 12345);
		markRevlogAdded('lp-gil:999');
		markKvChanged('cr-roadmap-checks-v1', 5000);

		expect(hasPendingD1Changes()).toBe(true);
		expect(loadDirtyTracker()).toEqual({
			notes: ['item:lp-gil'],
			cards: ['lp-gil'],
			revKeys: ['lp-gil:999'],
			kv: { 'cr-roadmap-checks-v1': 5000 }
		});
		expect(loadTombstones()).toEqual({
			notes: {},
			cards: { 'lp-gil': 12345 }
		});

		// Recreating the card clears its tombstone
		markCardChanged('lp-gil');
		expect(loadTombstones().cards).toEqual({});

		clearD1SyncState();
		expect(hasPendingD1Changes()).toBe(false);
	});

	it('clears legacy GitHub Gist localStorage keys on migration', () => {
		window.localStorage.setItem('os_github_token_v1', 'ghp_legacy');
		window.localStorage.setItem('os_github_gist_id_v1', 'gist-1');
		expect(readLegacyGitHubToken()).toBe('ghp_legacy');

		clearLegacyGistStorage();
		expect(readLegacyGitHubToken()).toBe('');
		expect(window.localStorage.getItem('os_github_gist_id_v1')).toBeNull();
	});

	it('performs GET delta pull when clean and POST delta sync when dirty', async () => {
		saveD1SyncSeq(4);
		window.localStorage.setItem('cr-roadmap-checks-v1', JSON.stringify({ q1: true }));

		const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			if (url === '/api/sync?since=4' && (!init?.method || init.method === 'GET')) {
				return new Response(
					JSON.stringify({
						serverSeq: 5,
						notes: [],
						cards: [],
						revlogs: [],
						kv: [
							{
								key: 'cr-roadmap-checks-v1',
								value: { q1: true, q2: true },
								updatedAt: 9000,
								serverSeq: 5
							}
						]
					}),
					{ status: 200 }
				);
			}
			if (url === '/api/sync' && init?.method === 'POST') {
				return new Response(
					JSON.stringify({
						serverSeq: 6,
						notes: [],
						cards: [],
						revlogs: [],
						kv: []
					}),
					{ status: 200 }
				);
			}
			return new Response('Not found', { status: 404 });
		});
		globalThis.fetch = fetchMock as typeof fetch;

		const pullRes = await syncWithD1({ mode: 'merge' });
		expect(pullRes.serverSeq).toBe(5);
		expect(pullRes.changed).toBe(true);
		expect(getD1SyncSeq()).toBe(5);
		expect(getD1LastSyncAt()).not.toBeNull();
		expect(JSON.parse(window.localStorage.getItem('cr-roadmap-checks-v1')!)).toEqual({
			q1: true,
			q2: true
		});

		// Now dirty a checklist and sync again -> triggers POST /api/sync
		markKvChanged('cr-roadmap-checks-v1', 9500);
		const pushRes = await syncWithD1({ mode: 'merge' });
		expect(pushRes.serverSeq).toBe(6);
		expect(hasPendingD1Changes()).toBe(false);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('throws SyncAuthError on 401 and returns fallback on failed fetchAuthSession', async () => {
		globalThis.fetch = vi.fn(async () => new Response('Unauthorized', { status: 401 })) as typeof fetch;

		await expect(syncWithD1({ mode: 'pull' })).rejects.toBeInstanceOf(SyncAuthError);

		const session = await fetchAuthSession();
		expect(session).toEqual({
			authenticated: false,
			user: null,
			syncSeq: 0,
			providers: { google: false, github: false }
		});
	});

	it('merges concurrent localStorage kv edits cleanly in applyD1Delta', async () => {
		window.localStorage.setItem('cr-roadmap-checks-v1', JSON.stringify({ q1: true }));
		markKvChanged('cr-roadmap-checks-v1', 1000);

		const res = await applyD1Delta(
			{
				serverSeq: 10,
				notes: [],
				cards: [],
				revlogs: [],
				kv: [
					{
						key: 'cr-roadmap-checks-v1',
						value: { q2: true },
						updatedAt: 2000,
						serverSeq: 10
					}
				]
			},
			'merge'
		);

		expect(res.changed).toBe(true);
		expect(JSON.parse(window.localStorage.getItem('cr-roadmap-checks-v1')!)).toEqual({
			q1: true,
			q2: true
		});
		expect(res.kvNeedsPush['cr-roadmap-checks-v1']).toBeTypeOf('number');
	});
});
