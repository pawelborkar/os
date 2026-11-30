export type Track = 'short' | 'long';
export type ModuleKind = 'coding' | 'theory' | 'output' | 'concept' | 'study';

export interface QuestionItem {
	id: string;
	slug?: string;
	title: string;
	priority: 'P0' | 'P1' | 'P2';
	difficulty: 'Easy' | 'Medium' | 'Hard';
	brief: string;
	answer?: string;
	follow?: string;
	code?: string;
	output?: string;
	points?: string[];
	ref?: string;
	related?: string;
	stars?: number;
	score?: number;
	peak?: number;
	freqSummary?: string;
	tech?: string[];
	ds?: string[];
	lists?: string[];
	csvTopics?: string[];
	pattern?: string | null;
}

export interface QuestionModule {
	id: string;
	track: Track;
	category: string;
	kind?: ModuleKind;
	name: string;
	description: string;
	ref: string;
	refLabel: string;
	items: QuestionItem[];
}

export interface FlattenedQuestion extends QuestionItem {
	moduleId: string;
	track: Track;
	category: string;
	kind: ModuleKind;
	pKey: string;
}

export interface BackendTask {
	id: string;
	text: string;
	badge?: string;
}

export interface BackendWeek {
	id: string;
	tag: string;
	title: string;
	tasks: BackendTask[];
}

export interface BackendPhase {
	phase: string;
	title: string;
	color: string;
	range: string;
	summary: string;
	weeks: BackendWeek[];
}

export interface AuthTask {
	id: string;
	text: string;
	badge?: string;
	note?: string;
}

export interface AuthGroup {
	id: string;
	title: string;
	tasks: AuthTask[];
}

export interface AuthSection {
	num: string;
	id: string;
	title: string;
	range: string;
	summary: string;
	groups: AuthGroup[];
}

export interface AiDayEntry {
	phase?: number;
	phaseTitle?: string;
	phaseGoal?: string;
	id?: number;
	name?: string;
	num?: string;
	off?: boolean;
	task?: string;
	sub?: string;
	tag?: string;
	milestone?: string;
}
