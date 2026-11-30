import rawData from './interviewQuestions.json';
import type { CardSeedInput } from '$lib/srs/fsrs';
import type { FlattenedQuestion, ModuleKind, QuestionItem, QuestionModule } from './types';

interface RawDataset {
	modules: QuestionModule[];
}

const dataset = rawData as unknown as RawDataset;

export const modules: QuestionModule[] = dataset.modules;

export const moduleKind = (mod: QuestionModule): ModuleKind =>
	mod.kind || (mod.track === 'short' ? 'coding' : 'study');

export const progressKey = (item: Pick<QuestionItem, 'id' | 'slug'>): string =>
	item.slug ? `lc:${item.slug}` : item.id;

export const allQuestions: FlattenedQuestion[] = modules.flatMap((m) =>
	m.items.map((item) => ({
		...item,
		moduleId: m.id,
		track: m.track,
		category: m.category,
		kind: moduleKind(m),
		pKey: progressKey(item)
	}))
);

export const questionById = new Map<string, FlattenedQuestion>(allQuestions.map((q) => [q.id, q]));

export const itemByProgressKey = new Map<string, FlattenedQuestion>();
for (const q of allQuestions) {
	if (!itemByProgressKey.has(q.pKey)) itemByProgressKey.set(q.pKey, q);
}

export function questionToCardSeed(q: FlattenedQuestion): CardSeedInput {
	if (q.slug) {
		const meta = [...(q.tech ?? []), ...(q.ds ?? [])].filter(Boolean).join(' · ');
		return {
			key: q.pKey,
			page: 'interview-questions',
			category: q.category,
			title: q.title,
			front: `${q.difficulty}${q.stars ? ` · ${q.stars}★` : ''}\nRecall optimal pattern, time/space complexity, and edge cases.`,
			back: meta ? `Pattern & DS: ${meta}${q.freqSummary ? `\n${q.freqSummary}` : ''}` : q.brief,
			ref: q.ref,
			priority: q.stars && q.stars >= 4 ? 'P0' : q.priority
		};
	}

	return {
		key: q.pKey,
		page: 'interview-questions',
		category: q.category,
		title: q.title,
		front: q.brief,
		back: q.answer || q.brief,
		code: q.code,
		output: q.output,
		follow: q.follow,
		ref: q.ref,
		priority: q.priority
	};
}

/**
 * 80/20 starter candidates: unique P0 theory/output/long-term items and 5-star DSA items.
 */
export function buildStarterDeckCandidates(): CardSeedInput[] {
	const seen = new Set<string>();
	const prioritized: FlattenedQuestion[] = [];
	const secondary: FlattenedQuestion[] = [];

	for (const q of allQuestions) {
		if (seen.has(q.pKey)) continue;
		seen.add(q.pKey);
		if (q.priority === 'P0' && (q.kind === 'theory' || q.kind === 'output' || q.track === 'long')) {
			prioritized.push(q);
		} else if (q.slug && (q.stars ?? 0) >= 5) {
			secondary.push(q);
		} else if (q.priority === 'P0') {
			secondary.push(q);
		}
	}

	return [...prioritized, ...secondary].map(questionToCardSeed);
}
