export type OAuthProvider = 'google' | 'github';

export interface D1Result<T = Record<string, unknown>> {
	results?: T[];
	success: boolean;
	meta?: Record<string, unknown>;
}

export interface D1PreparedStatement {
	bind(...values: unknown[]): D1PreparedStatement;
	first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
	all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
	run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface D1Database {
	prepare(query: string): D1PreparedStatement;
	batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

export interface CfEnv {
	DB?: D1Database;
	SESSION_SECRET?: string;
	GOOGLE_CLIENT_ID?: string;
	GOOGLE_CLIENT_SECRET?: string;
	GITHUB_CLIENT_ID?: string;
	VITE_GITHUB_CLIENT_ID?: string;
	GITHUB_CLIENT_SECRET?: string;
}

export interface CfContext {
	request: Request;
	env: CfEnv;
}

export interface PublicUser {
	id: string;
	provider: OAuthProvider;
	login: string;
	name?: string;
	avatar_url: string;
}

export interface SessionPayload {
	uid: string;
	login: string;
	provider: OAuthProvider;
	exp: number;
}

export interface OAuthStatePayload {
	provider: OAuthProvider;
	state: string;
	codeVerifier: string;
	nonce?: string;
	returnTo: string;
}
