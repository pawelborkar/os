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

export function sortStudyAheadCards(cards: SrsCardRecord[], now = new Date()): SrsCardRecord[] {
	const ahead = cards.filter((c) => !c.suspended && !isCardDue(c, now));
	return ahead.sort((a, b) => {
		const retDiff = getCardRetrievability(a, now) - getCardRetrievability(b, now);
		if (Math.abs(retDiff) > 0.01) return retDiff;
		return new Date(a.card.due).getTime() - new Date(b.card.due).getTime();
	});
}

export interface CardStatusInfo {
	kind: 'suspended' | 'due' | 'new' | 'scheduled';
	label: string;
}

export function getCardStatusInfo(record: SrsCardRecord, now = new Date()): CardStatusInfo {
	if (record.suspended) return { kind: 'suspended', label: 'Suspended' };
	if (record.card.state === State.New) return { kind: 'new', label: 'New · Due' };
	const dueDate = new Date(record.card.due);
	if (dueDate.getTime() <= now.getTime()) return { kind: 'due', label: 'Due now' };
	return { kind: 'scheduled', label: `In ${formatInterval(dueDate, now)}` };
}

export function inferCodeLanguage(category: string): string {
	const cat = category.toLowerCase();
	if (cat.includes('python') || cat.includes('fastapi')) return 'python';
	if (cat.includes('database') || cat.includes('postgres') || cat.includes('sql')) return 'sql';
	if (cat.includes('typescript')) return 'typescript';
	if (cat.includes('bash') || cat.includes('docker')) return 'bash';
	if (
		cat.includes('javascript') ||
		cat.includes('react') ||
		cat.includes('machine') ||
		cat.includes('dsa') ||
		cat.includes('blind75') ||
		cat.includes('neetcode')
	) {
		return 'javascript';
	}
	return 'plaintext';
}

export interface ForecastDay {
	label: string;
	dateKey: string;
	count: number;
}

export interface CategoryBreakdown {
	category: string;
	total: number;
	due: number;
	mastered: number;
}

export interface ReviewStats {
	total: number;
	dueNow: number;
	suspended: number;
	newCount: number;
	learningCount: number;
	masteredCount: number;
	leechCount: number;
	reviewedToday: number;
	streakDays: number;
	retention30dPct: number;
	nextDueText: string;
	forecast: ForecastDay[];
	byCategory: CategoryBreakdown[];
}

function toLocalDateKey(d: Date): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

export function computeReviewStats(
	cards: SrsCardRecord[],
	revlogs: SrsRevlogRecord[],
	now = new Date()
): ReviewStats {
	let dueNow = 0;
	let suspended = 0;
	let newCount = 0;
	let learningCount = 0;
	let masteredCount = 0;
	let leechCount = 0;
	let earliestFutureDue: Date | null = null;

	const catMap = new Map<string, CategoryBreakdown>();

	for (const c of cards) {
		const cat = c.category || c.page || 'General';
		const entry = catMap.get(cat) ?? { category: cat, total: 0, due: 0, mastered: 0 };
		entry.total += 1;

		if (c.suspended) {
			suspended += 1;
		} else {
			const dueDate = new Date(c.card.due);
			if (dueDate.getTime() <= now.getTime()) {
				dueNow += 1;
				entry.due += 1;
			} else if (!earliestFutureDue || dueDate.getTime() < earliestFutureDue.getTime()) {
				earliestFutureDue = dueDate;
			}
			if (c.card.state === State.New) newCount += 1;
			else if (c.card.state === State.Learning || c.card.state === State.Relearning)
				learningCount += 1;
			if ((c.card.stability ?? 0) >= 21) {
				masteredCount += 1;
				entry.mastered += 1;
			}
		}
		if (isCardLeech(c)) leechCount += 1;
		catMap.set(cat, entry);
	}

	const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	const todayKey = toLocalDateKey(todayStart);
	const thirtyDaysAgoMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;

	const revDays = new Set<string>();
	let reviewedToday = 0;
	let retTotal = 0;
	let retPass = 0;

	for (const log of revlogs) {
		const dt = new Date(log.reviewAt);
		const k = toLocalDateKey(dt);
		revDays.add(k);
		if (k === todayKey) reviewedToday += 1;
		if (log.reviewAt >= thirtyDaysAgoMs) {
			retTotal += 1;
			if (log.rating !== Rating.Again) retPass += 1;
		}
	}

	let streakDays = 0;
	const yesterday = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - 1);
	let cursor: Date | null = revDays.has(todayKey)
		? todayStart
		: revDays.has(toLocalDateKey(yesterday))
			? yesterday
			: null;
	while (cursor && revDays.has(toLocalDateKey(cursor))) {
		streakDays += 1;
		cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
	}

	const forecast: ForecastDay[] = [];
	const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
	const futureCounts = new Map<string, number>();

	for (const c of cards) {
		if (c.suspended) continue;
		const dueDate = new Date(c.card.due);
		if (dueDate.getTime() > now.getTime()) {
			const dk = toLocalDateKey(dueDate);
			futureCounts.set(dk, (futureCounts.get(dk) ?? 0) + 1);
		}
	}

	for (let offset = 0; offset < 7; offset++) {
		const d = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() + offset);
		const dk = toLocalDateKey(d);
		const label = offset === 0 ? 'Today' : offset === 1 ? 'Tmrw' : dayNames[d.getDay()];
		const count = offset === 0 ? dueNow : (futureCounts.get(dk) ?? 0);
		forecast.push({ label, dateKey: dk, count });
	}

	const nextDueText =
		dueNow > 0
			? 'Due now'
			: earliestFutureDue
				? `in ${formatInterval(earliestFutureDue, now)}`
				: cards.length === 0
					? 'Deck empty'
					: 'None scheduled';

	return {
		total: cards.length,
		dueNow,
		suspended,
		newCount,
		learningCount,
		masteredCount,
		leechCount,
		reviewedToday,
		streakDays,
		retention30dPct: retTotal > 0 ? Math.round((retPass / retTotal) * 100) : 100,
		nextDueText,
		forecast,
		byCategory: [...catMap.values()].sort((a, b) => b.due - a.due || b.total - a.total)
	};
}
