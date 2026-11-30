import { getStudyDB, type NoteRecord, type NoteScope, type SrsCardRecord } from '$lib/db/dexie';
import {
	applyCardReview,
	createNewSrsCard,
	isCardDue,
	sortDueCards,
	type CardSeedInput,
	type Grade
} from '$lib/srs/fsrs';

class StudyStore {
	notesByKey = $state<Map<string, NoteRecord>>(new Map());
	cardsByKey = $state<Map<string, SrsCardRecord>>(new Map());
	loaded = $state(false);
	newCardCap = $state(10);
	private loadPromise: Promise<void> | null = null;

	dueCards = $derived.by(() => {
		const now = new Date();
		return sortDueCards([...this.cardsByKey.values()], now);
	});

	dueCount = $derived(this.dueCards.length);
	noteCount = $derived(
		[...this.notesByKey.values()].filter((n) => n.markdown.trim().length > 0).length
	);

	async ensureLoaded(): Promise<void> {
		if (this.loaded) return;
		if (this.loadPromise) return this.loadPromise;
		this.loadPromise = this.reload();
		return this.loadPromise;
	}

	async reload(): Promise<void> {
		const db = getStudyDB();
		if (!db) {
			this.loaded = true;
			return;
		}
		const [notes, cards] = await Promise.all([db.notes.toArray(), db.cards.toArray()]);
		this.notesByKey = new Map(notes.map((n) => [n.key, n]));
		this.cardsByKey = new Map(cards.map((c) => [c.key, c]));
		this.loaded = true;
	}

	getNote(key: string): NoteRecord | undefined {
		return this.notesByKey.get(key);
	}

	hasNote(key: string): boolean {
		const n = this.notesByKey.get(key);
		return Boolean(n && n.markdown.trim().length > 0);
	}

	async saveNote(params: {
		key: string;
		scope: NoteScope;
		page: string;
		title?: string;
		markdown: string;
		tags?: string[];
		confidence?: 1 | 2 | 3;
	}): Promise<void> {
		await this.ensureLoaded();
		const now = Date.now();
		const prev = this.notesByKey.get(params.key);
		const trimmed = params.markdown;

		const db = getStudyDB();
		if (!trimmed.trim() && !(params.tags?.length ?? prev?.tags.length)) {
			const next = new Map(this.notesByKey);
			next.delete(params.key);
			this.notesByKey = next;
			if (db) await db.notes.delete(params.key);
			return;
		}

		const record: NoteRecord = {
			key: params.key,
			scope: params.scope,
			page: params.page,
			title: params.title ?? prev?.title,
			markdown: trimmed,
			tags: params.tags ?? prev?.tags ?? [],
			confidence: params.confidence ?? prev?.confidence,
			createdAt: prev?.createdAt ?? now,
			updatedAt: now
		};

		const next = new Map(this.notesByKey);
		next.set(params.key, record);
		this.notesByKey = next;
		if (db) await db.notes.put(record);
	}

	hasCard(key: string): boolean {
		return this.cardsByKey.has(key);
	}

	isDue(key: string): boolean {
		const c = this.cardsByKey.get(key);
		return c ? isCardDue(c) : false;
	}

	async enrollCard(input: CardSeedInput): Promise<SrsCardRecord> {
		await this.ensureLoaded();
		const existing = this.cardsByKey.get(input.key);
		if (existing) return existing;

		const record = createNewSrsCard(input);
		const next = new Map(this.cardsByKey);
		next.set(input.key, record);
		this.cardsByKey = next;

		const db = getStudyDB();
		if (db) await db.cards.put(record);
		return record;
	}

	async removeCard(key: string): Promise<void> {
		await this.ensureLoaded();
		if (!this.cardsByKey.has(key)) return;
		const next = new Map(this.cardsByKey);
		next.delete(key);
		this.cardsByKey = next;

		const db = getStudyDB();
		if (db) await db.cards.delete(key);
	}

	async seedStarterDeck(candidates: CardSeedInput[], limit = this.newCardCap): Promise<number> {
		await this.ensureLoaded();
		if (this.cardsByKey.size > 0) return 0;

		const selected = candidates.slice(0, limit);
		if (!selected.length) return 0;

		const now = new Date();
		const records = selected.map((c) => createNewSrsCard(c, now));
		const next = new Map(this.cardsByKey);
		for (const r of records) next.set(r.key, r);
		this.cardsByKey = next;

		const db = getStudyDB();
		if (db) await db.cards.bulkPut(records);
		return records.length;
	}

	async enrollBatch(candidates: CardSeedInput[], limit = 10): Promise<number> {
		await this.ensureLoaded();
		const toAdd = candidates.filter((c) => !this.cardsByKey.has(c.key)).slice(0, limit);
		if (!toAdd.length) return 0;

		const now = new Date();
		const records = toAdd.map((c) => createNewSrsCard(c, now));
		const next = new Map(this.cardsByKey);
		for (const r of records) next.set(r.key, r);
		this.cardsByKey = next;

		const db = getStudyDB();
		if (db) await db.cards.bulkPut(records);
		return records.length;
	}

	async reviewCard(key: string, grade: Grade): Promise<SrsCardRecord | null> {
		await this.ensureLoaded();
		const current = this.cardsByKey.get(key);
		if (!current) return null;

		const { updatedCard, revlog } = applyCardReview(current, grade, new Date());
		const next = new Map(this.cardsByKey);
		next.set(key, updatedCard);
		this.cardsByKey = next;

		const db = getStudyDB();
		if (db) {
			await db.transaction('rw', db.cards, db.revlogs, async () => {
				await db.cards.put(updatedCard);
				await db.revlogs.add(revlog);
			});
		}
		return updatedCard;
	}
}

export const studyStore = new StudyStore();
