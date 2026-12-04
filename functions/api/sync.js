/**
 * Cloudflare D1 incremental delta sync endpoint.
 * Routes:
 *   GET  /api/sync?since=<seq>  -> returns rows with server_seq > since
 *   POST /api/sync              -> applies local mutations (merge or replace) + returns server deltas
 */
import { jsonResponse, requireAuthenticatedUser } from '../_lib/session.js';

const BATCH_SIZE = 50;

async function runBatched(db, statements) {
	for (let i = 0; i < statements.length; i += BATCH_SIZE) {
		await db.batch(statements.slice(i, i + BATCH_SIZE));
	}
}

function safeParse(raw) {
	if (typeof raw !== 'string' || !raw) return null;
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

async function fetchDeltasSince(db, userId, since) {
	const [notesRes, cardsRes, revlogsRes, kvRes] = await db.batch([
		db
			.prepare(
				'SELECT key, data_json, updated_at, deleted_at, server_seq FROM notes WHERE user_id = ? AND server_seq > ?'
			)
			.bind(userId, since),
		db
			.prepare(
				'SELECT key, data_json, updated_at, deleted_at, server_seq FROM cards WHERE user_id = ? AND server_seq > ?'
			)
			.bind(userId, since),
		db
			.prepare(
				'SELECT rev_key, data_json, review_at, server_seq FROM revlogs WHERE user_id = ? AND server_seq > ?'
			)
			.bind(userId, since),
		db
			.prepare(
				'SELECT key, data_json, updated_at, server_seq FROM kv WHERE user_id = ? AND server_seq > ?'
			)
			.bind(userId, since)
	]);

	return {
		notes: (notesRes.results ?? []).map((r) => ({
			key: r.key,
			record: safeParse(r.data_json),
			updatedAt: Number(r.updated_at),
			deletedAt: r.deleted_at !== null && r.deleted_at !== undefined ? Number(r.deleted_at) : null,
			serverSeq: Number(r.server_seq)
		})),
		cards: (cardsRes.results ?? []).map((r) => ({
			key: r.key,
			record: safeParse(r.data_json),
			updatedAt: Number(r.updated_at),
			deletedAt: r.deleted_at !== null && r.deleted_at !== undefined ? Number(r.deleted_at) : null,
			serverSeq: Number(r.server_seq)
		})),
		revlogs: (revlogsRes.results ?? [])
			.map((r) => ({
				revKey: r.rev_key,
				record: safeParse(r.data_json),
				reviewAt: Number(r.review_at),
				serverSeq: Number(r.server_seq)
			}))
			.filter((r) => r.record !== null),
		kv: (kvRes.results ?? []).map((r) => ({
			key: r.key,
			value: safeParse(r.data_json),
			updatedAt: Number(r.updated_at),
			serverSeq: Number(r.server_seq)
		}))
	};
}

export async function onRequestGet({ request, env }) {
	const auth = await requireAuthenticatedUser(request, env);
	if (auth.error) return auth.error;

	const userId = auth.session.uid;
	const url = new URL(request.url);
	const rawSince = Number(url.searchParams.get('since') ?? '0');
	const since = Number.isFinite(rawSince) && rawSince >= 0 ? Math.floor(rawSince) : 0;

	const userRow = await env.DB.prepare('SELECT sync_seq FROM users WHERE id = ?')
		.bind(userId)
		.first();

	if (!userRow) {
		return jsonResponse({ error: 'User account not found.' }, 401);
	}

	const serverSeq = Number(userRow.sync_seq ?? 0);
	if (since >= serverSeq) {
		return jsonResponse({
			serverSeq,
			notes: [],
			cards: [],
			revlogs: [],
			kv: []
		});
	}

	const deltas = await fetchDeltasSince(env.DB, userId, since);
	return jsonResponse({ serverSeq, ...deltas });
}

export async function onRequestPost({ request, env }) {
	const auth = await requireAuthenticatedUser(request, env);
	if (auth.error) return auth.error;

	const userId = auth.session.uid;

	let body;
	try {
		body = await request.json();
	} catch {
		return jsonResponse({ error: 'Invalid JSON sync payload.' }, 400);
	}

	const mode = body?.mode === 'replace' ? 'replace' : 'merge';
	const rawSince = Number(body?.since ?? 0);
	const since = Number.isFinite(rawSince) && rawSince >= 0 ? Math.floor(rawSince) : 0;

	const notes = Array.isArray(body?.notes) ? body.notes : [];
	const cards = Array.isArray(body?.cards) ? body.cards : [];
	const revlogs = Array.isArray(body?.revlogs) ? body.revlogs : [];
	const kv = Array.isArray(body?.kv) ? body.kv : [];

	const userRow = await env.DB.prepare('SELECT sync_seq FROM users WHERE id = ?')
		.bind(userId)
		.first();
	if (!userRow) {
		return jsonResponse({ error: 'User account not found.' }, 401);
	}

	const currentServerSeq = Number(userRow.sync_seq ?? 0);

	if (mode === 'replace') {
		const now = Date.now();
		const seqRow = await env.DB.prepare(
			'UPDATE users SET sync_seq = sync_seq + 1, updated_at = ? WHERE id = ? RETURNING sync_seq'
		)
			.bind(now, userId)
			.first();
		const nextSeq = Number(seqRow?.sync_seq ?? currentServerSeq + 1);

		const statements = [
			env.DB.prepare('DELETE FROM notes WHERE user_id = ?').bind(userId),
			env.DB.prepare('DELETE FROM cards WHERE user_id = ?').bind(userId),
			env.DB.prepare('DELETE FROM revlogs WHERE user_id = ?').bind(userId),
			env.DB.prepare('DELETE FROM kv WHERE user_id = ?').bind(userId)
		];

		for (const n of notes) {
			if (!n?.key) continue;
			const updatedAt = Number(n.updatedAt) || now;
			const deletedAt = n.deletedAt ? Number(n.deletedAt) : null;
			const dataJson = deletedAt ? null : JSON.stringify(n.record ?? null);
			statements.push(
				env.DB.prepare(
					'INSERT INTO notes (user_id, key, data_json, updated_at, deleted_at, server_seq) VALUES (?, ?, ?, ?, ?, ?)'
				).bind(userId, String(n.key), dataJson, updatedAt, deletedAt, nextSeq)
			);
		}

		for (const c of cards) {
			if (!c?.key) continue;
			const updatedAt = Number(c.updatedAt) || now;
			const deletedAt = c.deletedAt ? Number(c.deletedAt) : null;
			const dataJson = deletedAt ? null : JSON.stringify(c.record ?? null);
			statements.push(
				env.DB.prepare(
					'INSERT INTO cards (user_id, key, data_json, updated_at, deleted_at, server_seq) VALUES (?, ?, ?, ?, ?, ?)'
				).bind(userId, String(c.key), dataJson, updatedAt, deletedAt, nextSeq)
			);
		}

		for (const r of revlogs) {
			if (!r?.revKey || !r?.record) continue;
			statements.push(
				env.DB.prepare(
					'INSERT OR IGNORE INTO revlogs (user_id, rev_key, data_json, review_at, server_seq) VALUES (?, ?, ?, ?, ?)'
				).bind(userId, String(r.revKey), JSON.stringify(r.record), Number(r.reviewAt) || now, nextSeq)
			);
		}

		for (const item of kv) {
			if (!item?.key) continue;
			statements.push(
				env.DB.prepare(
					'INSERT INTO kv (user_id, key, data_json, updated_at, server_seq) VALUES (?, ?, ?, ?, ?)'
				).bind(userId, String(item.key), JSON.stringify(item.value ?? null), Number(item.updatedAt) || now, nextSeq)
			);
		}

		await runBatched(env.DB, statements);

		return jsonResponse({
			serverSeq: nextSeq,
			notes: [],
			cards: [],
			revlogs: [],
			kv: []
		});
	}

	const serverDeltas =
		since < currentServerSeq
			? await fetchDeltasSince(env.DB, userId, since)
			: { notes: [], cards: [], revlogs: [], kv: [] };

	const hasIncoming =
		notes.length > 0 || cards.length > 0 || revlogs.length > 0 || kv.length > 0;
	if (!hasIncoming) {
		return jsonResponse({ serverSeq: currentServerSeq, ...serverDeltas });
	}

	const now = Date.now();
	const seqRow = await env.DB.prepare(
		'UPDATE users SET sync_seq = sync_seq + 1, updated_at = ? WHERE id = ? RETURNING sync_seq'
	)
		.bind(now, userId)
		.first();
	const nextSeq = Number(seqRow?.sync_seq ?? currentServerSeq + 1);

	const statements = [];

	for (const n of notes) {
		if (!n?.key) continue;
		const updatedAt = Number(n.updatedAt) || now;
		const deletedAt = n.deletedAt ? Number(n.deletedAt) : null;
		const dataJson = deletedAt ? null : JSON.stringify(n.record ?? null);
		statements.push(
			env.DB.prepare(
				`INSERT INTO notes (user_id, key, data_json, updated_at, deleted_at, server_seq)
				 VALUES (?, ?, ?, ?, ?, ?)
				 ON CONFLICT(user_id, key) DO UPDATE SET
				   data_json = CASE WHEN excluded.updated_at >= notes.updated_at THEN excluded.data_json ELSE notes.data_json END,
				   deleted_at = CASE WHEN excluded.updated_at >= notes.updated_at THEN excluded.deleted_at ELSE notes.deleted_at END,
				   updated_at = CASE WHEN excluded.updated_at >= notes.updated_at THEN excluded.updated_at ELSE notes.updated_at END,
				   server_seq = CASE WHEN excluded.updated_at >= notes.updated_at THEN excluded.server_seq ELSE notes.server_seq END`
			).bind(userId, String(n.key), dataJson, updatedAt, deletedAt, nextSeq)
		);
	}

	for (const c of cards) {
		if (!c?.key) continue;
		const updatedAt = Number(c.updatedAt) || now;
		const deletedAt = c.deletedAt ? Number(c.deletedAt) : null;
		const dataJson = deletedAt ? null : JSON.stringify(c.record ?? null);
		statements.push(
			env.DB.prepare(
				`INSERT INTO cards (user_id, key, data_json, updated_at, deleted_at, server_seq)
				 VALUES (?, ?, ?, ?, ?, ?)
				 ON CONFLICT(user_id, key) DO UPDATE SET
				   data_json = CASE WHEN excluded.updated_at >= cards.updated_at THEN excluded.data_json ELSE cards.data_json END,
				   deleted_at = CASE WHEN excluded.updated_at >= cards.updated_at THEN excluded.deleted_at ELSE cards.deleted_at END,
				   updated_at = CASE WHEN excluded.updated_at >= cards.updated_at THEN excluded.updated_at ELSE cards.updated_at END,
				   server_seq = CASE WHEN excluded.updated_at >= cards.updated_at THEN excluded.server_seq ELSE cards.server_seq END`
			).bind(userId, String(c.key), dataJson, updatedAt, deletedAt, nextSeq)
		);
	}

	for (const r of revlogs) {
		if (!r?.revKey || !r?.record) continue;
		statements.push(
			env.DB.prepare(
				'INSERT OR IGNORE INTO revlogs (user_id, rev_key, data_json, review_at, server_seq) VALUES (?, ?, ?, ?, ?)'
			).bind(userId, String(r.revKey), JSON.stringify(r.record), Number(r.reviewAt) || now, nextSeq)
		);
	}

	for (const item of kv) {
		if (!item?.key) continue;
		const updatedAt = Number(item.updatedAt) || now;
		statements.push(
			env.DB.prepare(
				`INSERT INTO kv (user_id, key, data_json, updated_at, server_seq)
				 VALUES (?, ?, ?, ?, ?)
				 ON CONFLICT(user_id, key) DO UPDATE SET
				   data_json = CASE WHEN excluded.updated_at >= kv.updated_at THEN excluded.data_json ELSE kv.data_json END,
				   updated_at = CASE WHEN excluded.updated_at >= kv.updated_at THEN excluded.updated_at ELSE kv.updated_at END,
				   server_seq = CASE WHEN excluded.updated_at >= kv.updated_at THEN excluded.server_seq ELSE kv.server_seq END`
			).bind(userId, String(item.key), JSON.stringify(item.value ?? null), updatedAt, nextSeq)
		);
	}

	await runBatched(env.DB, statements);

	return jsonResponse({
		serverSeq: nextSeq,
		...serverDeltas
	});
}
