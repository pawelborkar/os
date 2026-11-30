import {
	createEmptyCard,
	fsrs,
	generatorParameters,
	Rating,
	State,
	type Grade,
	type RecordLogItem
} from 'ts-fsrs';
import {
	deserializeFsrsCard,
	serializeFsrsCard,
	type SrsCardRecord,
	type SrsRevlogRecord
} from '$lib/db/dexie';

export { Rating, State };
export type { Grade };

const scheduler = fsrs(
	generatorParameters({
		request_retention: 0.9,
		maximum_interval: 365,
		enable_fuzz: true,
		enable_short_term: true
	})
);

export interface CardSeedInput {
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
}

export function createNewSrsCard(input: CardSeedInput, now = new Date()): SrsCardRecord {
	const ts = now.getTime();
	return {
		...input,
		card: serializeFsrsCard(createEmptyCard(now)),
		suspended: false,
		createdAt: ts,
		updatedAt: ts
	};
}

export function isCardDue(record: SrsCardRecord, now = new Date()): boolean {
	if (record.suspended) return false;
	return new Date(record.card.due).getTime() <= now.getTime();
}

export function isCardLeech(record: SrsCardRecord): boolean {
	return (record.card.lapses ?? 0) >= 3;
}

export function getCardRetrievability(record: SrsCardRecord, now = new Date()): number {
	const card = deserializeFsrsCard(record.card);
	if (card.state === State.New) return 1;
	return scheduler.get_retrievability(card, now, false);
}

export interface RatingPreview {
	grade: Grade;
	label: string;
	intervalText: string;
	item: RecordLogItem;
}

const GRADE_META: Array<{ grade: Grade; label: string }> = [
	{ grade: Rating.Again, label: 'Again' },
	{ grade: Rating.Hard, label: 'Hard' },
	{ grade: Rating.Good, label: 'Good' },
	{ grade: Rating.Easy, label: 'Easy' }
];

export function previewCardRatings(record: SrsCardRecord, now = new Date()): RatingPreview[] {
	const card = deserializeFsrsCard(record.card);
	const outcomes = scheduler.repeat(card, now);
	return GRADE_META.map(({ grade, label }) => {
		const item = outcomes[grade];
		return {
			grade,
			label,
			intervalText: formatInterval(item.card.due, now),
			item
		};
	});
}

export function applyCardReview(
	record: SrsCardRecord,
	grade: Grade,
	now = new Date()
): { updatedCard: SrsCardRecord; revlog: SrsRevlogRecord } {
	const card = deserializeFsrsCard(record.card);
	const { card: nextCard, log } = scheduler.next(card, now, grade);
	const reviewAt = now.getTime();
	return {
		updatedCard: {
			...record,
			card: serializeFsrsCard(nextCard),
			updatedAt: reviewAt
		},
		revlog: {
			key: record.key,
			rating: log.rating,
			state: log.state,
			due: log.due.toISOString(),
			stability: log.stability,
			difficulty: log.difficulty,
			scheduled_days: log.scheduled_days,
			reviewAt
		}
	};
}

export function formatInterval(due: Date, now = new Date()): string {
	const diffMs = Math.max(0, due.getTime() - now.getTime());
	const mins = Math.round(diffMs / 60000);
	if (mins < 60) return `${Math.max(1, mins)}m`;
	const hours = Math.round(mins / 60);
	if (hours < 24) return `${hours}h`;
	const days = Math.round(hours / 24);
	if (days < 30) return `${days}d`;
	const months = Math.round(days / 30);
	if (months < 12) return `${months}mo`;
	const years = (days / 365).toFixed(1).replace(/\.0$/, '');
	return `${years}y`;
}

export function sortDueCards(cards: SrsCardRecord[], now = new Date()): SrsCardRecord[] {
	const due = cards.filter((c) => isCardDue(c, now));
	return due.sort((a, b) => {
		// Prioritize active/lapsed cards sorted by lowest retrievability, then new P0 cards
		const aNew = a.card.state === State.New ? 1 : 0;
		const bNew = b.card.state === State.New ? 1 : 0;
		if (aNew !== bNew) return aNew - bNew;
		if (aNew === 0) {
			const retDiff = getCardRetrievability(a, now) - getCardRetrievability(b, now);
			if (Math.abs(retDiff) > 0.01) return retDiff;
		}
		return new Date(a.card.due).getTime() - new Date(b.card.due).getTime();
	});
}
