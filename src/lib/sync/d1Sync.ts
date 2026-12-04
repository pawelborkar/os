import {
	getStudyDB,
	type NoteRecord,
	type SrsCardRecord,
	type SrsRevlogRecord
} from '$lib/db/dexie';
import {
	exportWorkspaceSnapshot,
	LOCAL_STORAGE_KEYS,
	mergeLocalStorageKey,
	readLocalStorageSnapshot
} from './backup';

const D1_SYNC_SEQ_KEY = 'os_d1_sync_seq_v1';
const D1_LAST_SYNC_KEY = 'os_d1_last_sync_v1';
const D1_TOMBSTONES_KEY = 'os_d1_tombstones_v1';
const D1_DIRTY_KEY = 'os_d1_dirty_v1';
const LEGACY_GIST_TOKEN_KEY = 'os_github_token_v1';
const LEGACY_GIST_KEYS = [
	LEGACY_GIST_TOKEN_KEY,
	'os_github_gist_id_v1',
	'os_github_last_sync_v1',
	'os_github_oauth_state_v1',
	'os_github_oauth_toast_v1'
] as const;

export type OAuthProvider = 'google' | 'github';

export interface OAuthProvidersStatus {
	google: boolean;
	github: boolean;
}

export interface SyncUser {
	id: string;
	provider?: OAuthProvider;
	login: string;
	name?: string;
	avatar_url: string;
}

export interface AuthSessionResponse {
	authenticated: boolean;
	user: SyncUser | null;
	syncSeq: number;
	providers?: OAuthProvidersStatus;
}

export interface D1NoteDelta {
	key: string;
	record: NoteRecord | null;
	updatedAt: number;
	deletedAt: number | null;
	serverSeq?: number;
}

export interface D1CardDelta {
	key: string;
	record: SrsCardRecord | null;
	updatedAt: number;
	deletedAt: number | null;
	serverSeq?: number;
}

export interface D1RevlogDelta {
	revKey: string;
	record: SrsRevlogRecord;
	reviewAt: number;
	serverSeq?: number;
}

export interface D1KvDelta {
	key: string;
	value: unknown;
	updatedAt: number;
	serverSeq?: number;
}

export interface D1SyncResponse {
	serverSeq: number;
	notes: D1NoteDelta[];
	cards: D1CardDelta[];
	revlogs: D1RevlogDelta[];
	kv: D1KvDelta[];
}

export interface SyncTombstones {
	notes: Record<string, number>;
	cards: Record<string, number>;
}

export interface DirtyTracker {
	notes: string[];
	cards: string[];
	revKeys: string[];
	kv: Record<string, number>;
}

export class SyncAuthError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'SyncAuthError';
	}
}

function readJsonStorage<T>(key: string, fallback: T): T {
	if (typeof window === 'undefined') return fallback;
	try {
		const raw = window.localStorage.getItem(key);
		return raw ? (JSON.parse(raw) as T) : fallback;
	} catch {
		return fallback;
	}
}

function writeJsonStorage(key: string, value: unknown): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// Ignore restricted/quota storage errors
	}
}

export function getD1SyncSeq(): number {
	if (typeof window === 'undefined') return 0;
	try {
		const raw = Number(window.localStorage.getItem(D1_SYNC_SEQ_KEY) ?? '0');
		return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
	} catch {
		return 0;
	}
}

export function saveD1SyncSeq(seq: number): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(D1_SYNC_SEQ_KEY, String(Math.max(0, Math.floor(seq))));
	} catch {
		// Ignore
	}
}

export function getD1LastSyncAt(): number | null {
	if (typeof window === 'undefined') return null;
	try {
		const raw = Number(window.localStorage.getItem(D1_LAST_SYNC_KEY) ?? '0');
		return Number.isFinite(raw) && raw > 0 ? raw : null;
	} catch {
		return null;
	}
}

export function saveD1LastSyncAt(ts: number | null): void {
	if (typeof window === 'undefined') return;
	try {
		if (ts && Number.isFinite(ts)) window.localStorage.setItem(D1_LAST_SYNC_KEY, String(ts));
		else window.localStorage.removeItem(D1_LAST_SYNC_KEY);
	} catch {
		// Ignore
	}
}

export function loadTombstones(): SyncTombstones {
	const raw = readJsonStorage<Partial<SyncTombstones>>(D1_TOMBSTONES_KEY, {});
	return {
		notes: raw.notes && typeof raw.notes === 'object' ? raw.notes : {},
		cards: raw.cards && typeof raw.cards === 'object' ? raw.cards : {}
	};
}

function saveTombstones(tombstones: SyncTombstones): void {
	writeJsonStorage(D1_TOMBSTONES_KEY, tombstones);
}

export function loadDirtyTracker(): DirtyTracker {
	const raw = readJsonStorage<Partial<DirtyTracker>>(D1_DIRTY_KEY, {});
	return {
		notes: Array.isArray(raw.notes) ? raw.notes : [],
		cards: Array.isArray(raw.cards) ? raw.cards : [],
		revKeys: Array.isArray(raw.revKeys) ? raw.revKeys : [],
		kv: raw.kv && typeof raw.kv === 'object' ? raw.kv : {}
	};
}

function saveDirtyTracker(dirty: DirtyTracker): void {
	writeJsonStorage(D1_DIRTY_KEY, dirty);
}

export function hasPendingD1Changes(): boolean {
	const d = loadDirtyTracker();
	return (
		d.notes.length > 0 ||
		d.cards.length > 0 ||
		d.revKeys.length > 0 ||
		Object.keys(d.kv).length > 0
	);
}

export function markNoteChanged(key: string, deletedAt?: number): void {
	const dirty = loadDirtyTracker();
	if (!dirty.notes.includes(key)) dirty.notes.push(key);
	saveDirtyTracker(dirty);

	const tombstones = loadTombstones();
	if (deletedAt) {
		tombstones.notes[key] = deletedAt;
	} else {
		delete tombstones.notes[key];
	}
	saveTombstones(tombstones);
}

export function markCardChanged(key: string, deletedAt?: number): void {
	const dirty = loadDirtyTracker();
	if (!dirty.cards.includes(key)) dirty.cards.push(key);
	saveDirtyTracker(dirty);

	const tombstones = loadTombstones();
	if (deletedAt) {
		tombstones.cards[key] = deletedAt;
	} else {
		delete tombstones.cards[key];
	}
	saveTombstones(tombstones);
}

export function markRevlogAdded(revKey: string): void {
	const dirty = loadDirtyTracker();
	if (!dirty.revKeys.includes(revKey)) dirty.revKeys.push(revKey);
	saveDirtyTracker(dirty);
}

export function markKvChanged(key: string, updatedAt = Date.now()): void {
	const dirty = loadDirtyTracker();
	dirty.kv[key] = updatedAt;
	saveDirtyTracker(dirty);
}

export function clearD1SyncState(): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.removeItem(D1_SYNC_SEQ_KEY);
		window.localStorage.removeItem(D1_LAST_SYNC_KEY);
		window.localStorage.removeItem(D1_DIRTY_KEY);
		window.localStorage.removeItem(D1_TOMBSTONES_KEY);
	} catch {
		// Ignore
	}
}

export function readLegacyGitHubToken(): string {
	if (typeof window === 'undefined') return '';
	try {
		return window.localStorage.getItem(LEGACY_GIST_TOKEN_KEY) ?? '';
	} catch {
		return '';
	}
}

export function clearLegacyGistStorage(): void {
	if (typeof window === 'undefined') return;
	for (const key of LEGACY_GIST_KEYS) {
		try {
			window.localStorage.removeItem(key);
			window.sessionStorage.removeItem(key);
		} catch {
			// Ignore
		}
	}
}

export function buildOAuthStartUrl(provider: OAuthProvider, returnTo = '/'): string {
	const safeReturnTo =
		returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
	const params = new URLSearchParams({ returnTo: safeReturnTo });
	return `/api/auth/${provider}?${params.toString()}`;
}

export type AuthCallbackNotice =
	| { status: 'ok'; provider: OAuthProvider }
	| { status: 'error'; message: string };

export function parseAuthCallbackUrl(href: string): {
	notice: AuthCallbackNotice | null;
	cleanedRelativeUrl: string;
} {
	const url = new URL(href);
	const okRaw = url.searchParams.get('auth_ok');
	const errRaw = url.searchParams.get('auth_error');

	if (!okRaw && !errRaw) {
		return {
			notice: null,
			cleanedRelativeUrl: `${url.pathname}${url.search}${url.hash}`
		};
	}

	url.searchParams.delete('auth_ok');
	url.searchParams.delete('auth_error');
	const cleanedRelativeUrl = `${url.pathname}${url.search}${url.hash}`;

	if (errRaw) {
		return {
			notice: { status: 'error', message: errRaw },
			cleanedRelativeUrl
		};
	}

	const provider: OAuthProvider = okRaw === 'google' ? 'google' : 'github';
	return {
		notice: { status: 'ok', provider },
		cleanedRelativeUrl
	};
}

export function consumeAuthCallbackQuery(): AuthCallbackNotice | null {
	if (typeof window === 'undefined') return null;
	const { notice, cleanedRelativeUrl } = parseAuthCallbackUrl(window.location.href);
	if (notice) {
		window.history.replaceState(window.history.state, '', cleanedRelativeUrl);
	}
	return notice;
}

export async function fetchAuthSession(): Promise<AuthSessionResponse> {
	const res = await fetch('/api/auth/me', {
		credentials: 'include',
		cache: 'no-store'
	});
	if (!res.ok) {
		return {
			authenticated: false,
			user: null,
			syncSeq: 0,
			providers: { google: false, github: false }
		};
	}
	return (await res.json()) as AuthSessionResponse;
}

export async function signInWithGitHubToken(token: string): Promise<{
	user: SyncUser;
	syncSeq: number;
}> {
	const res = await fetch('/api/auth/token', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ token })
	});
	const data = (await res.json().catch(() => ({}))) as {
		user?: SyncUser;
		syncSeq?: number;
		error?: string;
	};
	if (!res.ok || !data.user) {
		throw new Error(data.error || `Token sign-in failed (${res.status}).`);
	}
	return { user: data.user, syncSeq: Number(data.syncSeq ?? 0) };
}

export async function logoutD1Session(): Promise<void> {
	await fetch('/api/auth/logout', {
		method: 'POST',
		credentials: 'include'
	}).catch(() => {});
	clearD1SyncState();
}

export function resolveNoteMerge(
	localNote: NoteRecord | undefined,
	localDeletedAt: number | undefined,
	incoming: D1NoteDelta
): { action: 'put'; record: NoteRecord } | { action: 'delete'; deletedAt: number } | { action: 'noop' } {
	const localTs = Math.max(localNote?.updatedAt ?? 0, localDeletedAt ?? 0);
	if (incoming.updatedAt <= localTs) return { action: 'noop' };
	if (incoming.deletedAt) return { action: 'delete', deletedAt: incoming.deletedAt };
	if (incoming.record) return { action: 'put', record: incoming.record };
	return { action: 'noop' };
}

export function resolveCardMerge(
	localCard: SrsCardRecord | undefined,
	localDeletedAt: number | undefined,
	incoming: D1CardDelta
): { action: 'put'; record: SrsCardRecord } | { action: 'delete'; deletedAt: number } | { action: 'noop' } {
	const localTs = Math.max(localCard?.updatedAt ?? 0, localDeletedAt ?? 0);
	if (incoming.updatedAt <= localTs) return { action: 'noop' };
	if (incoming.deletedAt) return { action: 'delete', deletedAt: incoming.deletedAt };
	if (incoming.record) return { action: 'put', record: incoming.record };
	return { action: 'noop' };
}

export async function applyD1Delta(
	delta: D1SyncResponse,
	mode: 'merge' | 'replace' = 'merge'
): Promise<{
	changed: boolean;
	kvNeedsPush: Record<string, number>;
}> {
	const db = getStudyDB();
	let changed = false;
	const kvNeedsPush: Record<string, number> = {};
	const tombstones = loadTombstones();
	const dirty = loadDirtyTracker();

	if (mode === 'replace') {
		if (typeof window !== 'undefined') {
			const incomingMap = new Map(delta.kv.map((item) => [item.key, item.value]));
			for (const key of LOCAL_STORAGE_KEYS) {
				try {
					if (incomingMap.has(key)) {
						window.localStorage.setItem(key, JSON.stringify(incomingMap.get(key)));
					} else {
						window.localStorage.removeItem(key);
					}
				} catch {
					// Ignore
				}
			}
		}

		if (db) {
			const liveNotes = delta.notes
				.filter((n) => !n.deletedAt && n.record)
				.map((n) => n.record as NoteRecord);
			const liveCards = delta.cards
				.filter((c) => !c.deletedAt && c.record)
				.map((c) => c.record as SrsCardRecord);
			const strippedRevs = delta.revlogs.map(({ record }) => {
				const { id: _id, ...rest } = record;
				return rest;
			});

			await db.transaction('rw', db.notes, db.cards, db.revlogs, async () => {
				await Promise.all([db.notes.clear(), db.cards.clear(), db.revlogs.clear()]);
				if (liveNotes.length) await db.notes.bulkPut(liveNotes);
				if (liveCards.length) await db.cards.bulkPut(liveCards);
				if (strippedRevs.length) await db.revlogs.bulkAdd(strippedRevs);
			});
		}

		saveTombstones({ notes: {}, cards: {} });
		saveDirtyTracker({ notes: [], cards: [], revKeys: [], kv: {} });
		saveD1SyncSeq(delta.serverSeq);
		return { changed: true, kvNeedsPush };
	}

	if (typeof window !== 'undefined' && delta.kv.length > 0) {
		for (const item of delta.kv) {
			if (!LOCAL_STORAGE_KEYS.includes(item.key as (typeof LOCAL_STORAGE_KEYS)[number])) continue;
			try {
				const rawLocal = window.localStorage.getItem(item.key);
				const localVal = rawLocal !== null ? JSON.parse(rawLocal) : null;
				const wasLocallyDirty = item.key in dirty.kv;
				const nextVal =
					localVal !== null && wasLocallyDirty
						? mergeLocalStorageKey(item.key, localVal, item.value)
						: item.value;
				const nextJson = JSON.stringify(nextVal);
				if (rawLocal !== nextJson) {
					window.localStorage.setItem(item.key, nextJson);
					changed = true;
				}
				if (wasLocallyDirty && nextJson !== JSON.stringify(item.value)) {
					kvNeedsPush[item.key] = Date.now();
				}
			} catch {
				// Ignore
			}
		}
	}

	if (db && (delta.notes.length > 0 || delta.cards.length > 0 || delta.revlogs.length > 0)) {
		const [localNotes, localCards, localRevlogs] = await Promise.all([
			delta.notes.length ? db.notes.toArray() : Promise.resolve([]),
			delta.cards.length ? db.cards.toArray() : Promise.resolve([]),
			delta.revlogs.length ? db.revlogs.toArray() : Promise.resolve([])
		]);

		const noteMap = new Map(localNotes.map((n) => [n.key, n]));
		const notesToPut: NoteRecord[] = [];
		const notesToDelete: string[] = [];

		for (const n of delta.notes) {
			const res = resolveNoteMerge(noteMap.get(n.key), tombstones.notes[n.key], n);
			if (res.action === 'put') {
				notesToPut.push(res.record);
				delete tombstones.notes[n.key];
				changed = true;
			} else if (res.action === 'delete') {
				if (noteMap.has(n.key)) notesToDelete.push(n.key);
				tombstones.notes[n.key] = res.deletedAt;
				changed = true;
			}
		}

		const cardMap = new Map(localCards.map((c) => [c.key, c]));
		const cardsToPut: SrsCardRecord[] = [];
		const cardsToDelete: string[] = [];

		for (const c of delta.cards) {
			const res = resolveCardMerge(cardMap.get(c.key), tombstones.cards[c.key], c);
			if (res.action === 'put') {
				cardsToPut.push(res.record);
				delete tombstones.cards[c.key];
				changed = true;
			} else if (res.action === 'delete') {
				if (cardMap.has(c.key)) cardsToDelete.push(c.key);
				tombstones.cards[c.key] = res.deletedAt;
				changed = true;
			}
		}

		const revKeys = new Set(localRevlogs.map((r) => `${r.key}:${r.reviewAt}`));
		const newRevs: Omit<SrsRevlogRecord, 'id'>[] = [];
		for (const r of delta.revlogs) {
			if (!revKeys.has(r.revKey)) {
				revKeys.add(r.revKey);
				const { id: _id, ...rest } = r.record;
				newRevs.push(rest);
				changed = true;
			}
		}

		if (
			notesToPut.length ||
			notesToDelete.length ||
			cardsToPut.length ||
			cardsToDelete.length ||
			newRevs.length
		) {
			await db.transaction('rw', db.notes, db.cards, db.revlogs, async () => {
				if (notesToPut.length) await db.notes.bulkPut(notesToPut);
				if (notesToDelete.length) await db.notes.bulkDelete(notesToDelete);
				if (cardsToPut.length) await db.cards.bulkPut(cardsToPut);
				if (cardsToDelete.length) await db.cards.bulkDelete(cardsToDelete);
				if (newRevs.length) await db.revlogs.bulkAdd(newRevs);
			});
		}

		saveTombstones(tombstones);
	}

	saveD1SyncSeq(delta.serverSeq);
	return { changed, kvNeedsPush };
}

async function buildSyncPayload(fullSnapshot: boolean): Promise<{
	notes: D1NoteDelta[];
	cards: D1CardDelta[];
	revlogs: D1RevlogDelta[];
	kv: D1KvDelta[];
}> {
	const db = getStudyDB();
	const tombstones = loadTombstones();
	const dirty = loadDirtyTracker();

	if (fullSnapshot) {
		const snap = await exportWorkspaceSnapshot();
		const notes: D1NoteDelta[] = snap.notes.map((n) => ({
			key: n.key,
			record: n,
			updatedAt: n.updatedAt,
			deletedAt: null
		}));
		const liveNoteKeys = new Set(snap.notes.map((n) => n.key));
		for (const [k, deletedAt] of Object.entries(tombstones.notes)) {
			if (!liveNoteKeys.has(k)) {
				notes.push({ key: k, record: null, updatedAt: deletedAt, deletedAt });
			}
		}

		const cards: D1CardDelta[] = snap.cards.map((c) => ({
			key: c.key,
			record: c,
			updatedAt: c.updatedAt,
			deletedAt: null
		}));
		const liveCardKeys = new Set(snap.cards.map((c) => c.key));
		for (const [k, deletedAt] of Object.entries(tombstones.cards)) {
			if (!liveCardKeys.has(k)) {
				cards.push({ key: k, record: null, updatedAt: deletedAt, deletedAt });
			}
		}

		const revlogs: D1RevlogDelta[] = snap.revlogs.map((r) => ({
			revKey: `${r.key}:${r.reviewAt}`,
			record: r,
			reviewAt: r.reviewAt
		}));

		const now = Date.now();
		const kv: D1KvDelta[] = Object.entries(snap.localStorage).map(([key, value]) => ({
			key,
			value,
			updatedAt: dirty.kv[key] ?? now
		}));

		return { notes, cards, revlogs, kv };
	}

	const notes: D1NoteDelta[] = [];
	const cards: D1CardDelta[] = [];
	const revlogs: D1RevlogDelta[] = [];

	if (db) {
		if (dirty.notes.length) {
			const foundNotes = await db.notes.bulkGet(dirty.notes);
			for (let i = 0; i < dirty.notes.length; i += 1) {
				const key = dirty.notes[i];
				const rec = foundNotes[i];
				if (rec) {
					notes.push({ key, record: rec, updatedAt: rec.updatedAt, deletedAt: null });
				} else {
					const deletedAt = tombstones.notes[key] ?? Date.now();
					notes.push({ key, record: null, updatedAt: deletedAt, deletedAt });
				}
			}
		}

		if (dirty.cards.length) {
			const foundCards = await db.cards.bulkGet(dirty.cards);
			for (let i = 0; i < dirty.cards.length; i += 1) {
				const key = dirty.cards[i];
				const rec = foundCards[i];
				if (rec) {
					cards.push({ key, record: rec, updatedAt: rec.updatedAt, deletedAt: null });
				} else {
					const deletedAt = tombstones.cards[key] ?? Date.now();
					cards.push({ key, record: null, updatedAt: deletedAt, deletedAt });
				}
			}
		}

		if (dirty.revKeys.length) {
			const dirtySet = new Set(dirty.revKeys);
			const allRevs = await db.revlogs.toArray();
			for (const r of allRevs) {
				const rk = `${r.key}:${r.reviewAt}`;
				if (dirtySet.has(rk)) {
					revlogs.push({ revKey: rk, record: r, reviewAt: r.reviewAt });
				}
			}
		}
	}

	const ls = readLocalStorageSnapshot();
	const kv: D1KvDelta[] = [];
	for (const [key, updatedAt] of Object.entries(dirty.kv)) {
		if (key in ls) {
			kv.push({ key, value: ls[key], updatedAt });
		}
	}

	return { notes, cards, revlogs, kv };
}

export async function syncWithD1(
	options: { mode?: 'merge' | 'push' | 'pull' } = {}
): Promise<{
	serverSeq: number;
	syncedAt: number;
	changed: boolean;
	counts: { notes: number; cards: number; revlogs: number };
}> {
	const mode = options.mode ?? 'merge';

	if (mode === 'pull') {
		const res = await fetch('/api/sync?since=0', {
			credentials: 'include',
			cache: 'no-store'
		});
		if (res.status === 401) throw new SyncAuthError('Session expired. Please sign in again.');
		if (!res.ok) throw new Error(`D1 sync pull failed (${res.status}).`);
		const delta = (await res.json()) as D1SyncResponse;
		const applied = await applyD1Delta(delta, 'replace');
		const syncedAt = Date.now();
		saveD1LastSyncAt(syncedAt);
		const snap = await exportWorkspaceSnapshot();
		return {
			serverSeq: delta.serverSeq,
			syncedAt,
			changed: applied.changed,
			counts: {
				notes: snap.notes.length,
				cards: snap.cards.length,
				revlogs: snap.revlogs.length
			}
		};
	}

	const since = getD1SyncSeq();
	const fullSnapshot = mode === 'push' || since === 0;
	const pending = hasPendingD1Changes();

	if (mode === 'merge' && !fullSnapshot && !pending) {
		const res = await fetch(`/api/sync?since=${since}`, {
			credentials: 'include',
			cache: 'no-store'
		});
		if (res.status === 401) throw new SyncAuthError('Session expired. Please sign in again.');
		if (!res.ok) throw new Error(`D1 delta pull failed (${res.status}).`);
		const delta = (await res.json()) as D1SyncResponse;
		const applied = await applyD1Delta(delta, 'merge');
		const syncedAt = Date.now();
		saveD1LastSyncAt(syncedAt);
		const snap = await exportWorkspaceSnapshot();
		return {
			serverSeq: delta.serverSeq,
			syncedAt,
			changed: applied.changed,
			counts: {
				notes: snap.notes.length,
				cards: snap.cards.length,
				revlogs: snap.revlogs.length
			}
		};
	}

	const payload = await buildSyncPayload(fullSnapshot);
	const serverMode = mode === 'push' ? 'replace' : 'merge';

	const res = await fetch('/api/sync', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			mode: serverMode,
			since,
			...payload
		})
	});

	if (res.status === 401) throw new SyncAuthError('Session expired. Please sign in again.');
	if (!res.ok) {
		const errBody = (await res.json().catch(() => ({}))) as { error?: string };
		throw new Error(errBody.error || `D1 sync failed (${res.status}).`);
	}

	const delta = (await res.json()) as D1SyncResponse;
	const applied = await applyD1Delta(delta, 'merge');

	// Clear pushed dirty items and keep only any kv keys that merged with concurrent remote data
	saveDirtyTracker({
		notes: [],
		cards: [],
		revKeys: [],
		kv: applied.kvNeedsPush
	});

	// If a concurrent checklist merge modified a kv value, push that merged union right back
	if (Object.keys(applied.kvNeedsPush).length > 0) {
		const followUp = await buildSyncPayload(false);
		if (followUp.kv.length > 0) {
			const followRes = await fetch('/api/sync', {
				method: 'POST',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					mode: 'merge',
					since: delta.serverSeq,
					notes: [],
					cards: [],
					revlogs: [],
					kv: followUp.kv
				})
			});
			if (followRes.ok) {
				const followData = (await followRes.json()) as D1SyncResponse;
				saveD1SyncSeq(followData.serverSeq);
				saveDirtyTracker({ notes: [], cards: [], revKeys: [], kv: {} });
			}
		}
	}

	const syncedAt = Date.now();
	saveD1LastSyncAt(syncedAt);
	const snap = await exportWorkspaceSnapshot();
	return {
		serverSeq: getD1SyncSeq(),
		syncedAt,
		changed: applied.changed,
		counts: {
			notes: snap.notes.length,
			cards: snap.cards.length,
			revlogs: snap.revlogs.length
		}
	};
}
