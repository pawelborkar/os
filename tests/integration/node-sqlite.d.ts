declare module 'node:sqlite' {
	export class StatementSync {
		get(...params: unknown[]): Record<string, unknown> | undefined;
		all(...params: unknown[]): Array<Record<string, unknown>>;
		run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
	}

	export class DatabaseSync {
		constructor(location: string);
		exec(sql: string): void;
		prepare(sql: string): StatementSync;
		close(): void;
	}
}
