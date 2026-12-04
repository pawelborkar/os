import {
	getStudyDB,
	type NoteRecord,
	type NoteScope,
	type SrsCardRecord,
	type SrsRevlogRecord
} from '$lib/db/dexie';
import {
	applyCardReview,
	computeReviewStats,
	createNewSrsCard,
	isCardDue,
	sortDueCards,
	type CardSeedInput,
	type Grade
} from '$lib/srs/fsrs';
import { markCardChanged, markNoteChanged, markRevlogAdded } from '$lib/sync/d1Sync';

export interface ReviewUndoEntry {
	previousCard: SrsCardRecord;
	revlogId?: number;
	grade: Grade;
	kind: 'review' | 'suspend';
}

function clonePlainCard(record: SrsCardRecord): SrsCardRecord {
	return {
		key: record.key,
		page: record.page,
		category: record.category,
		title: record.title,
		front: record.front,
		back: record.back,
		...(record.code !== undefined ? { code: record.code } : {}),
		...(record.output !== undefined ? { output: record.output } : {}),
		...(record.follow !== undefined ? { follow: record.follow } : {}),
		...(record.ref !== undefined ? { ref: record.ref } : {}),
		...(record.priority !== undefined ? { priority: record.priority } : {}),
		card: {
			due: record.card.due,
			stability: record.card.stability,
			difficulty: record.card.difficulty,
			elapsed_days: record.card.elapsed_days,
			scheduled_days: record.card.scheduled_days,
			learning_steps: record.card.learning_steps,
			reps: record.card.reps,
			lapses: record.card.lapses,
			state: record.card.state,
			...(record.card.last_review !== undefined ? { last_review: record.card.last_review } : {})
		},
		suspended: Boolean(record.suspended),
		createdAt: record.createdAt,
		updatedAt: record.updatedAt
	};
}

class StudyStore {
	notesByKey = $state<Map<string, NoteRecord>>(new Map());
	cardsByKey = $state<Map<string, SrsCardRecord>>(new Map());
	revlogs = $state<SrsRevlogRecord[]>([]);
	loaded = $state(false);
	newCardCap = $state(10);
	private loadPromise: Promise<void> | null = null;
	private mutationListeners = new Set<() => void>();

	onMutation(listener: () => void): () => void {
		this.mutationListeners.add(listener);
		return () => this.mutationListeners.delete(listener);
	}

	private notifyMutation(): void {
		for (const listener of this.mutationListeners) {
			try {
				listener();
			} catch {
				// Ignore listener errors
			}
		}
	}

	dueCards = $derived.by(() => {
		const now = new Date();
		return sortDueCards([...this.cardsByKey.values()], now);
	});

	dueCount = $derived(this.dueCards.length);
	enrolledCount = $derived(this.cardsByKey.size);
	reviewStats = $derived(computeReviewStats([...this.cardsByKey.values()], this.revlogs));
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
		const [notes, cards, revlogs] = await Promise.all([
			db.notes.toArray(),
			db.cards.toArray(),
			db.revlogs.toArray()
		]);
		this.notesByKey = new Map(notes.map((n) => [n.key, n]));
		this.cardsByKey = new Map(cards.map((c) => [c.key, c]));
		this.revlogs = revlogs;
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
			markNoteChanged(params.key, now);
			this.notifyMutation();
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
		markNoteChanged(params.key);
		this.notifyMutation();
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
		markCardChanged(input.key);
		this.notifyMutation();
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
		markCardChanged(key, Date.now());
		this.notifyMutation();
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
		for (const r of records) markCardChanged(r.key);
		this.notifyMutation();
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
		for (const r of records) markCardChanged(r.key);
		this.notifyMutation();
		return records.length;
	}

	async enrollMany(candidates: CardSeedInput[]): Promise<number> {
		return this.enrollBatch(candidates, candidates.length);
	}

	async enrollPack(
		candidates: CardSeedInput[],
		limit = candidates.length
	): Promise<{ added: number; total: number }> {
		const added = await this.enrollBatch(candidates, limit);
		return { added, total: candidates.length };
	}

	async reviewCard(key: string, grade: Grade): Promise<SrsCardRecord | null> {
		const res = await this.reviewCardWithUndo(key, grade);
		return res?.updatedCard ?? null;
	}

	async reviewCardWithUndo(
		key: string,
		grade: Grade
	): Promise<{ updatedCard: SrsCardRecord; undoEntry: ReviewUndoEntry } | null> {
		await this.ensureLoaded();
		const current = this.cardsByKey.get(key);
		if (!current) return null;

		const previousCard = clonePlainCard(current);
		const { updatedCard, revlog } = applyCardReview(previousCard, grade, new Date());
		const plainUpdated = clonePlainCard(updatedCard);
		const next = new Map(this.cardsByKey);
		next.set(key, plainUpdated);
		this.cardsByKey = next;

		let revlogId: number | undefined;
		const db = getStudyDB();
		if (db) {
			await db.transaction('rw', db.cards, db.revlogs, async () => {
				await db.cards.put(plainUpdated);
				revlogId = await db.revlogs.add(revlog);
			});
		}
		markCardChanged(key);
		markRevlogAdded(`${revlog.key}:${revlog.reviewAt}`);
		this.revlogs = [...this.revlogs, { ...revlog, ...(revlogId !== undefined ? { id: revlogId } : {}) }];
		this.notifyMutation();
		return {
			updatedCard: plainUpdated,
			undoEntry: { previousCard, revlogId, grade, kind: 'review' }
		};
	}

	async setCardSuspended(
		key: string,
		suspended: boolean
	): Promise<{ updatedCard: SrsCardRecord; undoEntry: ReviewUndoEntry } | null> {
		await this.ensureLoaded();
		const current = this.cardsByKey.get(key);
		if (!current) return null;

		const previousCard = clonePlainCard(current);
		const updatedCard = clonePlainCard({
			...previousCard,
			suspended,
			updatedAt: Date.now()
		});
		const next = new Map(this.cardsByKey);
		next.set(key, updatedCard);
		this.cardsByKey = next;

		const db = getStudyDB();
		if (db) await db.cards.put(updatedCard);
		markCardChanged(key);
		this.notifyMutation();

		return {
			updatedCard,
			undoEntry: { previousCard, grade: 1 as Grade, kind: 'suspend' }
		};
	}

	async undoReview(entry: ReviewUndoEntry): Promise<void> {
		await this.ensureLoaded();
		const plainPrev = clonePlainCard(entry.previousCard);
		const next = new Map(this.cardsByKey);
		next.set(plainPrev.key, plainPrev);
		this.cardsByKey = next;

		const db = getStudyDB();
		if (db) {
			await db.transaction('rw', db.cards, db.revlogs, async () => {
				await db.cards.put(plainPrev);
				if (entry.revlogId !== undefined) {
					await db.revlogs.delete(entry.revlogId);
				}
			});
		}
		markCardChanged(plainPrev.key);
		if (entry.revlogId !== undefined) {
			this.revlogs = this.revlogs.filter((r) => r.id !== entry.revlogId);
		} else if (entry.kind === 'review' && this.revlogs.length > 0) {
			this.revlogs = this.revlogs.slice(0, -1);
		}
		this.notifyMutation();
	}
}

export const studyStore = new StudyStore();
