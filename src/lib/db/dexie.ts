import Dexie, { type Table } from 'dexie';
import type { Card, Rating, State } from 'ts-fsrs';

export type NoteScope = 'item' | 'module' | 'page';

export interface NoteRecord {
	key: string;
	scope: NoteScope;
	page: string;
	title?: string;
	markdown: string;
	tags: string[];
	confidence?: 1 | 2 | 3;
	createdAt: number;
	updatedAt: number;
}

export interface SerializedCard {
	due: string;
	stability: number;
	difficulty: number;
	elapsed_days: number;
	scheduled_days: number;
	learning_steps: number;
	reps: number;
	lapses: number;
	state: State;
	last_review?: string;
}

export interface SrsCardRecord {
	key: string;
	page: string;
	category: string;
	title: string;
	front: string;
	back: string;
	code?: string;
	output?: string;
	follow?: string;
	ref?: string;
	priority?: string;
	card: SerializedCard;
	suspended: boolean;
	createdAt: number;
	updatedAt: number;
}

export interface SrsRevlogRecord {
	id?: number;
	key: string;
	rating: Rating;
	state: State;
	due: string;
	stability: number;
	difficulty: number;
	scheduled_days: number;
	reviewAt: number;
}

export interface KvRecord {
	key: string;
	value: unknown;
}

class OsStudyDB extends Dexie {
	notes!: Table<NoteRecord, string>;
	cards!: Table<SrsCardRecord, string>;
	revlogs!: Table<SrsRevlogRecord, number>;
	kv!: Table<KvRecord, string>;

	constructor() {
		super('os_pawel_study_v1');
		this.version(1).stores({
			notes: '&key, scope, page, updatedAt',
			cards: '&key, page, category, updatedAt',
			revlogs: '++id, key, reviewAt',
			kv: '&key'
		});
	}
}

let dbInstance: OsStudyDB | null = null;

export function getStudyDB(): OsStudyDB | null {
	if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return null;
	if (!dbInstance) {
		dbInstance = new OsStudyDB();
	}
	return dbInstance;
}

export function serializeFsrsCard(card: Card): SerializedCard {
	return {
		due: card.due instanceof Date ? card.due.toISOString() : new Date(card.due).toISOString(),
		stability: card.stability,
		difficulty: card.difficulty,
		elapsed_days: card.elapsed_days,
		scheduled_days: card.scheduled_days,
		learning_steps: card.learning_steps,
		reps: card.reps,
		lapses: card.lapses,
		state: card.state,
		last_review: card.last_review ? new Date(card.last_review).toISOString() : undefined
	};
}

export function deserializeFsrsCard(s: SerializedCard): Card {
	return {
		due: new Date(s.due),
		stability: s.stability,
		difficulty: s.difficulty,
		elapsed_days: s.elapsed_days ?? 0,
		scheduled_days: s.scheduled_days ?? 0,
		learning_steps: s.learning_steps ?? 0,
		reps: s.reps ?? 0,
		lapses: s.lapses ?? 0,
		state: s.state,
		last_review: s.last_review ? new Date(s.last_review) : undefined
	};
}
