import rawAi from '$lib/data/aiRoadmap.json';
import rawAuth from '$lib/data/authChecklist.json';
import rawBackend from '$lib/data/backendRoadmap.json';
import {
	allQuestions,
	buildStarterDeckCandidates,
	questionToCardSeed
} from '$lib/data/interviewQuestions';
import type {
	AiDayEntry,
	AuthSection,
	AuthTask,
	BackendPhase,
	BackendTask,
	FlattenedQuestion
} from '$lib/data/types';
import type { CardSeedInput } from './fsrs';

export interface StudyPack {
	id: string;
	title: string;
	subtitle: string;
	page: string;
	candidates: CardSeedInput[];
}

export function makeAiCardSeed(day: AiDayEntry): CardSeedInput {
	return {
		key: `ai-roadmap:day-${day.id}`,
		page: 'ai-product-engineer',
		category: 'AI Product Engineer',
		title: `${day.num}: ${day.task}`,
		front: day.sub || day.task || '',
		back: `${day.task}${day.sub ? `\n${day.sub}` : ''}`,
		priority: day.tag === 'learn' || day.tag === 'prep' ? 'P0' : 'P1'
	};
}

export function makeAuthCardSeed(
	sec: AuthSection,
	groupTitle: string,
	task: AuthTask
): CardSeedInput {
	return {
		key: `auth:${task.id}`,
		page: 'auth',
		category: `Auth · ${sec.title}`,
		title: task.text,
		front: `${sec.title} · ${groupTitle}\n${task.note ? `Focus: ${task.note}\n` : ''}Explain how it works, how to implement it, or what breaks it.`,
		back: task.note ? `${task.text} (${task.note})` : task.text,
		priority: task.badge === 'danger' || task.badge === 'explain' ? 'P0' : 'P1'
	};
}

export function makeBackendCardSeed(
	phase: BackendPhase,
	weekTitle: string,
	task: BackendTask
): CardSeedInput {
	return {
		key: `backend:${task.id}`,
		page: 'backend',
		category: `Backend · ${phase.title}`,
		title: task.text,
		front: `${phase.title} · ${weekTitle}\nExplain the pattern, tradeoffs, and how you'd implement or verify: "${task.text}"`,
		back: `Mastery target (${task.badge || 'core'}): ${task.text}`,
		priority: task.badge === 'exit' ? 'P0' : 'P1'
	};
}

function dedupQuestionSeeds(predicate: (q: FlattenedQuestion) => boolean): CardSeedInput[] {
	const seen = new Set<string>();
	const out: CardSeedInput[] = [];
	for (const q of allQuestions) {
		if (!predicate(q) || seen.has(q.pKey)) continue;
		seen.add(q.pKey);
		out.push(questionToCardSeed(q));
	}
	return out;
}

const aiDays = (rawAi.DAYS as AiDayEntry[]).filter((d) => d.id && !d.off);
const authSections = rawAuth as AuthSection[];
const backendPhases = rawBackend as BackendPhase[];

export const AI_STARTER_CANDIDATES: CardSeedInput[] = aiDays
	.filter((d) => d.tag === 'learn' || d.tag === 'prep')
	.map(makeAiCardSeed);

export const AUTH_STARTER_CANDIDATES: CardSeedInput[] = authSections.flatMap((s) =>
	s.groups.flatMap((g) => g.tasks.map((t) => makeAuthCardSeed(s, g.title, t)))
);

export const BACKEND_STARTER_CANDIDATES: CardSeedInput[] = backendPhases.flatMap((p) =>
	p.weeks.flatMap((w) => w.tasks.map((t) => makeBackendCardSeed(p, w.title, t)))
);

export const ALL_STARTER_CANDIDATES: CardSeedInput[] = buildStarterDeckCandidates();

export const CURATED_PACKS: StudyPack[] = [
	{
		id: 'starter-8020',
		title: '80/20 Starter Mix',
		subtitle: 'Highest-yield theory, output drills & backend essentials',
		page: 'interview-questions',
		candidates: ALL_STARTER_CANDIDATES
	},
	{
		id: 'js-react-p0',
		title: 'JS & React Essentials',
		subtitle: 'Core P0 closures, event loop, hooks & reconciliation',
		page: 'interview-questions',
		candidates: dedupQuestionSeeds(
			(q) =>
				q.track === 'short' &&
				(q.category === 'javascript' || q.category === 'react') &&
				q.priority === 'P0'
		)
	},
	{
		id: 'python-fastapi',
		title: 'Python & FastAPI',
		subtitle: 'GIL, asyncio, Pydantic v2, DI & production patterns',
		page: 'interview-questions',
		candidates: dedupQuestionSeeds((q) => q.track === 'long' && q.category === 'python')
	},
	{
		id: 'postgres-redis',
		title: 'PostgreSQL & Redis',
		subtitle: 'Indexes, EXPLAIN ANALYZE, MVCC & caching patterns',
		page: 'interview-questions',
		candidates: dedupQuestionSeeds((q) => q.track === 'long' && q.category === 'database')
	},
	{
		id: 'applied-ai',
		title: 'Applied AI & RAG',
		subtitle: 'Retrieval, chunking, reranking, evals & tool calling',
		page: 'interview-questions',
		candidates: dedupQuestionSeeds((q) => q.track === 'long' && q.category === 'ai')
	},
	{
		id: 'system-design',
		title: 'System Design & Scale',
		subtitle: 'Queues, rate limiting, consistency & SLO architecture',
		page: 'interview-questions',
		candidates: dedupQuestionSeeds((q) => q.track === 'long' && q.category === 'systems')
	},
	{
		id: 'top-dsa',
		title: 'Top DSA Patterns (4–5★)',
		subtitle: 'Highest-frequency Blind 75, NeetCode & FG 300 problems',
		page: 'interview-questions',
		candidates: dedupQuestionSeeds((q) => Boolean(q.slug) && (q.stars ?? 0) >= 4)
	},
	{
		id: 'auth-security',
		title: 'Auth Security Mastery',
		subtitle: 'JWTs, Argon2, refresh rotation & XSS/CSRF defenses',
		page: 'auth',
		candidates: AUTH_STARTER_CANDIDATES
	},
	{
		id: 'backend-10w',
		title: 'Backend 10-Week Plan',
		subtitle: 'FastAPI, SQLAlchemy 2.0, Alembic & Docker tasks',
		page: 'backend',
		candidates: BACKEND_STARTER_CANDIDATES
	},
	{
		id: 'ai-roadmap',
		title: 'AI Engineer Prep',
		subtitle: 'Learn & interview prep milestones from the 6-week plan',
		page: 'ai-product-engineer',
		candidates: AI_STARTER_CANDIDATES
	}
];
