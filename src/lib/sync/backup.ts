import {
	getStudyDB,
	type NoteRecord,
	type SrsCardRecord,
	type SrsRevlogRecord
} from '$lib/db/dexie';

export const LOCAL_STORAGE_KEYS = [
	'cr-roadmap-checks-v1',
	'cr-roadmap-activity-v1',
	'cr-roadmap-theme-v1',
	'cr-roadmap-sidebar-v1',
	'cr-roadmap-concept-queue-v1',
	'pawel_roadmap_v1',
	'auth_checklist_v1',
	'roadmap-state',
	'training_log_v3'
] as const;

export interface WorkspaceSnapshot {
	version: 2;
	exportedAt: number;
	localStorage: Record<string, unknown>;
	notes: NoteRecord[];
	cards: SrsCardRecord[];
	revlogs: SrsRevlogRecord[];
}

export function readLocalStorageSnapshot(): Record<string, unknown> {
	if (typeof window === 'undefined') return {};
	const out: Record<string, unknown> = {};
	for (const key of LOCAL_STORAGE_KEYS) {
		try {
			const raw = window.localStorage.getItem(key);
			if (raw !== null) out[key] = JSON.parse(raw);
		} catch {
			// Ignore malformed entries
		}
	}
	return out;
}

export async function exportWorkspaceSnapshot(): Promise<WorkspaceSnapshot> {
	const db = getStudyDB();
	const [notes, cards, revlogs] = db
		? await Promise.all([db.notes.toArray(), db.cards.toArray(), db.revlogs.toArray()])
		: [[], [], []];

	return {
		version: 2,
		exportedAt: Date.now(),
		localStorage: readLocalStorageSnapshot(),
		notes,
		cards,
		revlogs
	};
}

export function isValidSnapshot(data: unknown): data is WorkspaceSnapshot {
	if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
	const obj = data as Partial<WorkspaceSnapshot>;
	return (
		obj.version === 2 &&
		Array.isArray(obj.notes) &&
		Array.isArray(obj.cards) &&
		Array.isArray(obj.revlogs) &&
		typeof obj.localStorage === 'object' &&
		obj.localStorage !== null
	);
}

/**
 * Merge an incoming snapshot with local IndexedDB and localStorage state.
 * Uses updatedAt LWW for notes & cards and union merge for completion maps.
 */
export async function mergeWorkspaceSnapshot(
	incoming: WorkspaceSnapshot,
	mode: 'merge' | 'replace' = 'merge'
): Promise<{ notes: number; cards: number; revlogs: number }> {
	const db = getStudyDB();

	// 1. Merge or replace localStorage keys
	if (typeof window !== 'undefined') {
		for (const key of LOCAL_STORAGE_KEYS) {
			if (!(key in incoming.localStorage)) continue;
			const incomingVal = incoming.localStorage[key];
			if (mode === 'replace') {
				try {
					window.localStorage.setItem(key, JSON.stringify(incomingVal));
				} catch {
					// Ignore quota errors
				}
				continue;
			}
			try {
				const existingRaw = window.localStorage.getItem(key);
				const existingVal = existingRaw ? JSON.parse(existingRaw) : null;
				const merged = mergeLocalStorageKey(key, existingVal, incomingVal);
				window.localStorage.setItem(key, JSON.stringify(merged));
			} catch {
				// Ignore
			}
		}
	}

	if (!db) return { notes: 0, cards: 0, revlogs: 0 };

	if (mode === 'replace') {
		await db.transaction('rw', db.notes, db.cards, db.revlogs, async () => {
			await Promise.all([db.notes.clear(), db.cards.clear(), db.revlogs.clear()]);
			if (incoming.notes.length) await db.notes.bulkPut(incoming.notes);
			if (incoming.cards.length) await db.cards.bulkPut(incoming.cards);
			if (incoming.revlogs.length) {
				const stripped = incoming.revlogs.map(({ id: _id, ...rest }) => rest);
				await db.revlogs.bulkAdd(stripped);
			}
		});
		return {
			notes: incoming.notes.length,
			cards: incoming.cards.length,
			revlogs: incoming.revlogs.length
		};
	}

	const [localNotes, localCards, localRevlogs] = await Promise.all([
		db.notes.toArray(),
		db.cards.toArray(),
		db.revlogs.toArray()
	]);

	const noteMap = new Map(localNotes.map((n) => [n.key, n]));
	for (const n of incoming.notes) {
		const prev = noteMap.get(n.key);
		if (!prev || (n.updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
			noteMap.set(n.key, n);
		}
	}

	const cardMap = new Map(localCards.map((c) => [c.key, c]));
	for (const c of incoming.cards) {
		const prev = cardMap.get(c.key);
		if (!prev || (c.updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
			cardMap.set(c.key, c);
		}
	}

	const revKeys = new Set(localRevlogs.map((r) => `${r.key}:${r.reviewAt}`));
	const newRevs: Omit<SrsRevlogRecord, 'id'>[] = [];
	for (const r of incoming.revlogs) {
		const rk = `${r.key}:${r.reviewAt}`;
		if (!revKeys.has(rk)) {
			revKeys.add(rk);
			const { id: _id, ...rest } = r;
			newRevs.push(rest);
		}
	}

	const mergedNotes = [...noteMap.values()];
	const mergedCards = [...cardMap.values()];
	await db.transaction('rw', db.notes, db.cards, db.revlogs, async () => {
		if (mergedNotes.length) await db.notes.bulkPut(mergedNotes);
		if (mergedCards.length) await db.cards.bulkPut(mergedCards);
		if (newRevs.length) await db.revlogs.bulkAdd(newRevs);
	});

	return {
		notes: mergedNotes.length,
		cards: mergedCards.length,
		revlogs: localRevlogs.length + newRevs.length
	};
}

export function mergeLocalStorageKey(key: string, localVal: unknown, remoteVal: unknown): unknown {
	if (!localVal || typeof localVal !== 'object') return remoteVal;
	if (!remoteVal || typeof remoteVal !== 'object') return localVal;

	if (key === 'cr-roadmap-checks-v1') {
		return { ...(localVal as Record<string, boolean>), ...(remoteVal as Record<string, boolean>) };
	}
	if (key === 'cr-roadmap-activity-v1') {
		const out: Record<string, string[]> = { ...(localVal as Record<string, string[]>) };
		for (const [date, items] of Object.entries(remoteVal as Record<string, string[]>)) {
			if (!Array.isArray(items)) continue;
			out[date] = [...new Set([...(out[date] ?? []), ...items])];
		}
		return out;
	}
	if (key === 'pawel_roadmap_v1' || key === 'auth_checklist_v1') {
		const l = localVal as { checked?: Record<string, boolean>; open?: Record<string, boolean> };
		const r = remoteVal as { checked?: Record<string, boolean>; open?: Record<string, boolean> };
		return {
			checked: { ...(l.checked ?? {}), ...(r.checked ?? {}) },
			open: { ...(l.open ?? {}), ...(r.open ?? {}) }
		};
	}
	if (key === 'roadmap-state') {
		return { ...(localVal as Record<string, unknown>), ...(remoteVal as Record<string, unknown>) };
	}
	return remoteVal;
}

export function buildNotesMarkdownExport(notes: NoteRecord[]): string {
	const lines = [
		'# os.pawel.in — Personal Engineering Notes',
		'',
		`Exported: ${new Date().toISOString()}`,
		''
	];
	const grouped = new Map<string, NoteRecord[]>();
	for (const n of notes) {
		if (!n.markdown.trim()) continue;
		const list = grouped.get(n.page) ?? [];
		list.push(n);
		grouped.set(n.page, list);
	}
	for (const [page, list] of grouped.entries()) {
		lines.push(`## ${page}`, '');
		for (const n of list.sort((a, b) => b.updatedAt - a.updatedAt)) {
			lines.push(`### ${n.title || n.key}`);
			if (n.tags.length) lines.push(`Tags: ${n.tags.map((t) => `#${t}`).join(' ')}`);
			lines.push('', n.markdown.trim(), '');
		}
	}
	return lines.join('\n');
}

export function buildAnkiTsvExport(cards: SrsCardRecord[], notesByKey: Map<string, NoteRecord>): string {
	const clean = (s: string) => s.replace(/\t/g, '  ').replace(/\r?\n/g, '<br>');
	return cards
		.map((c) => {
			const note = notesByKey.get(`item:${c.key}`)?.markdown?.trim();
			const front = [c.title, c.front, c.code ? `<pre><code>${c.code}</code></pre>` : '']
				.filter(Boolean)
				.join('<br><br>');
			const back = [
				c.output ? `<pre><code>${c.output}</code></pre>` : '',
				c.back,
				c.follow ? `<b>Follow-up:</b> ${c.follow}` : '',
				note ? `<b>My Notes:</b> ${note}` : ''
			]
				.filter(Boolean)
				.join('<br><br>');
			const tags = ['os-pawel', c.page, c.category, c.priority ?? '']
				.filter(Boolean)
				.join(' ');
			return `${clean(front)}\t${clean(back)}\t${clean(tags)}`;
		})
		.join('\n');
}
