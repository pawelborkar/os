import { expect, test, type Page } from '@playwright/test';

interface MockD1ServerState {
	authenticated: boolean;
	user: {
		id: string;
		provider: 'google' | 'github';
		login: string;
		name: string;
		avatar_url: string;
	} | null;
	serverSeq: number;
	notes: Array<{
		key: string;
		record: Record<string, unknown> | null;
		updatedAt: number;
		deletedAt: number | null;
		serverSeq: number;
	}>;
	cards: Array<{
		key: string;
		record: Record<string, unknown> | null;
		updatedAt: number;
		deletedAt: number | null;
		serverSeq: number;
	}>;
	revlogs: Array<{
		revKey: string;
		record: Record<string, unknown>;
		reviewAt: number;
		serverSeq: number;
	}>;
	kv: Array<{
		key: string;
		value: unknown;
		updatedAt: number;
		serverSeq: number;
	}>;
}

async function setupMockCloudflareApi(page: Page, state: MockD1ServerState) {
	await page.route('**/api/auth/**', async (route) => {
		const url = new URL(route.request().url());

		if (url.pathname === '/api/auth/me') {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					authenticated: state.authenticated,
					user: state.user,
					syncSeq: state.serverSeq,
					providers: { google: true, github: true }
				})
			});
			return;
		}

		if (url.pathname === '/api/auth/google' || url.pathname === '/api/auth/github') {
			const provider = url.pathname.endsWith('/google') ? 'google' : 'github';
			const returnTo = url.searchParams.get('returnTo') || '/';
			state.authenticated = true;
			state.user =
				provider === 'google'
					? {
							id: 'google:e2e-1',
							provider: 'google',
							login: 'pawel@example.com',
							name: 'Pawel Google',
							avatar_url: ''
						}
					: {
							id: 'github:e2e-2',
							provider: 'github',
							login: 'pawelborkar',
							name: 'Pawel GitHub',
							avatar_url: ''
						};

			const target = new URL(returnTo, url.origin);
			target.searchParams.set('auth_ok', provider);
			await route.fulfill({
				status: 302,
				headers: { Location: target.toString() }
			});
			return;
		}

		if (url.pathname === '/api/auth/logout') {
			state.authenticated = false;
			state.user = null;
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ ok: true })
			});
			return;
		}

		await route.fulfill({ status: 404, body: 'Not found' });
	});

	await page.route('**/api/sync**', async (route) => {
		if (!state.authenticated) {
			await route.fulfill({
				status: 401,
				contentType: 'application/json',
				body: JSON.stringify({ error: 'Not signed in.' })
			});
			return;
		}

		const req = route.request();
		const url = new URL(req.url());

		if (req.method() === 'GET') {
			const since = Number(url.searchParams.get('since') ?? '0');
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					serverSeq: state.serverSeq,
					notes: state.notes.filter((n) => n.serverSeq > since),
					cards: state.cards.filter((c) => c.serverSeq > since),
					revlogs: state.revlogs.filter((r) => r.serverSeq > since),
					kv: state.kv.filter((k) => k.serverSeq > since)
				})
			});
			return;
		}

		if (req.method() === 'POST') {
			const body = req.postDataJSON() as {
				mode?: 'merge' | 'replace';
				since?: number;
				notes?: Array<{
					key: string;
					record: Record<string, unknown> | null;
					updatedAt: number;
					deletedAt: number | null;
				}>;
				cards?: Array<{
					key: string;
					record: Record<string, unknown> | null;
					updatedAt: number;
					deletedAt: number | null;
				}>;
				revlogs?: Array<{
					revKey: string;
					record: Record<string, unknown>;
					reviewAt: number;
				}>;
				kv?: Array<{ key: string; value: unknown; updatedAt: number }>;
			};

			const since = Number(body.since ?? 0);
			const deltasBeforeWrite = {
				notes: state.notes.filter((n) => n.serverSeq > since),
				cards: state.cards.filter((c) => c.serverSeq > since),
				revlogs: state.revlogs.filter((r) => r.serverSeq > since),
				kv: state.kv.filter((k) => k.serverSeq > since)
			};

			const hasIncoming =
				(body.notes?.length ?? 0) > 0 ||
				(body.cards?.length ?? 0) > 0 ||
				(body.revlogs?.length ?? 0) > 0 ||
				(body.kv?.length ?? 0) > 0;

			if (body.mode === 'replace') {
				state.serverSeq += 1;
				state.notes = (body.notes ?? []).map((n) => ({ ...n, serverSeq: state.serverSeq }));
				state.cards = (body.cards ?? []).map((c) => ({ ...c, serverSeq: state.serverSeq }));
				state.revlogs = (body.revlogs ?? []).map((r) => ({ ...r, serverSeq: state.serverSeq }));
				state.kv = (body.kv ?? []).map((k) => ({ ...k, serverSeq: state.serverSeq }));
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						serverSeq: state.serverSeq,
						notes: [],
						cards: [],
						revlogs: [],
						kv: []
					})
				});
				return;
			}

			if (hasIncoming) {
				state.serverSeq += 1;
				for (const n of body.notes ?? []) {
					const idx = state.notes.findIndex((x) => x.key === n.key);
					const next = { ...n, serverSeq: state.serverSeq };
					if (idx >= 0) state.notes[idx] = next;
					else state.notes.push(next);
				}
				for (const k of body.kv ?? []) {
					const idx = state.kv.findIndex((x) => x.key === k.key);
					const next = { ...k, serverSeq: state.serverSeq };
					if (idx >= 0) state.kv[idx] = next;
					else state.kv.push(next);
				}
			}

			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					serverSeq: state.serverSeq,
					...deltasBeforeWrite
				})
			});
		}
	});
}

test.describe('Google & GitHub OAuth + Cloudflare D1 Sync E2E', () => {
	test('renders both Google and GitHub OAuth buttons and completes Google OAuth sign-in + initial cloud restore', async ({
		page
	}) => {
		const state: MockD1ServerState = {
			authenticated: false,
			user: null,
			serverSeq: 2,
			notes: [
				{
					key: 'page:auth',
					updatedAt: 5000,
					deletedAt: null,
					serverSeq: 2,
					record: {
						key: 'page:auth',
						scope: 'page',
						page: 'auth',
						title: 'Auth Mastery Notes',
						markdown: 'Use HttpOnly + SameSite=Lax cookies.',
						tags: [],
						createdAt: 4000,
						updatedAt: 5000
					}
				}
			],
			cards: [],
			revlogs: [],
			kv: [
				{
					key: 'auth_checklist_v1',
					value: { checked: { 'g1-t1': true }, open: { g1: true } },
					updatedAt: 5000,
					serverSeq: 2
				}
			]
		};

		await setupMockCloudflareApi(page, state);
		await page.goto('/auth.html');

		await page.getByRole('button', { name: 'Backup / Sync' }).click();
		const dialog = page.locator('dialog.os-apple-sheet');
		await expect(dialog).toBeVisible();

		await expect(dialog.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible();

		// Trigger Google OAuth -> redirects to /auth.html?auth_ok=google -> strips query & syncs D1
		await dialog.getByRole('button', { name: 'Continue with Google' }).click();

		await expect(page).toHaveURL(/\/auth(\.html)?$/);
		await expect(page.locator('.os-sync-toast')).toContainText('Signed in with Google as Pawel Google');

		// Open modal again to verify signed-in state & synced count
		await page.getByRole('button', { name: 'Backup / Sync' }).click();
		await expect(dialog.getByText('Pawel Google', { exact: true })).toBeVisible();
		await expect(dialog.getByText('Google', { exact: true })).toBeVisible();
		await expect(dialog.getByText('Rev #2')).toBeVisible();

		// Close modal and verify restored checklist & localStorage persisted
		await dialog.getByRole('button', { name: 'Close dialog' }).click();
		await expect(dialog).not.toBeVisible();

		const storedChecklist = await page.evaluate(() =>
			JSON.parse(window.localStorage.getItem('auth_checklist_v1') || '{}')
		);
		expect(storedChecklist.checked?.['g1-t1']).toBe(true);
	});

	test('supports GitHub OAuth sign-in, multi-device Pull Cloud updates, Push Local, and Sign Out on mobile', async ({
		page
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });

		const state: MockD1ServerState = {
			authenticated: false,
			user: null,
			serverSeq: 1,
			notes: [],
			cards: [],
			revlogs: [],
			kv: []
		};

		await setupMockCloudflareApi(page, state);
		await page.goto('/');

		await page.getByRole('button', { name: 'Backup / Cloud Sync' }).click();
		const dialog = page.locator('dialog.os-apple-sheet');
		await expect(dialog).toBeVisible();

		// Ensure no horizontal viewport overflow on mobile
		const hasOverflow = await page.evaluate(
			() => document.documentElement.scrollWidth > window.innerWidth
		);
		expect(hasOverflow).toBe(false);

		await dialog.getByRole('button', { name: 'Continue with GitHub' }).click();
		await expect(page.locator('.os-sync-toast')).toContainText('Signed in with GitHub as Pawel GitHub');

		// Simulate another device pushing a note to D1 while this browser is open
		state.serverSeq = 2;
		state.notes.push({
			key: 'item:remote-1',
			updatedAt: Date.now() + 1000,
			deletedAt: null,
			serverSeq: 2,
			record: {
				key: 'item:remote-1',
				scope: 'item',
				page: 'interview-questions',
				title: 'Remote Note',
				markdown: 'Synced from desktop',
				tags: [],
				createdAt: Date.now(),
				updatedAt: Date.now() + 1000
			}
		});

		await page.getByRole('button', { name: 'Backup / Cloud Sync' }).click();
		await dialog.getByRole('button', { name: 'Sync Now' }).click();
		await expect(dialog.getByText('Rev #2')).toBeVisible();
		await expect(dialog.getByText('Synced (1 notes, 0 FSRS cards).')).toBeVisible();

		// Test Pull Cloud override
		await dialog.locator('summary', { hasText: 'Device Sync Overrides' }).click();
		await dialog.getByRole('button', { name: 'Pull Cloud' }).click();
		await expect(dialog.getByText('Restored (1 notes, 0 FSRS cards).')).toBeVisible();

		// Sign out
		await dialog.getByRole('button', { name: 'Sign Out' }).click();
		await expect(dialog.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible();
	});

	test('surfaces OAuth cancellation errors cleanly and syncs checklist mutations to D1', async ({
		page
	}) => {
		const state: MockD1ServerState = {
			authenticated: false,
			user: null,
			serverSeq: 0,
			notes: [],
			cards: [],
			revlogs: [],
			kv: []
		};

		await setupMockCloudflareApi(page, state);
		await page.goto('/auth.html?auth_error=Sign-in+cancelled');

		await expect(page).toHaveURL(/\/auth(\.html)?$/);
		await expect(page.locator('.os-sync-toast')).toContainText('Sign-in cancelled');

		// Sign in via GitHub, toggle a checklist item, and verify debounced D1 delta push
		await page.getByRole('button', { name: 'Backup / Sync' }).click();
		await page.locator('dialog.os-apple-sheet').getByRole('button', { name: 'Continue with GitHub' }).click();
		await expect(page.locator('.os-sync-toast')).toContainText('Signed in with GitHub');

		const firstTaskToggle = page.locator('button.task-toggle').first();
		await firstTaskToggle.click();
		await expect(firstTaskToggle).toHaveAttribute('aria-pressed', 'true');

		await expect
			.poll(() => state.kv.find((k) => k.key === 'auth_checklist_v1'), { timeout: 6_000 })
			.toBeTruthy();
		expect(state.serverSeq).toBeGreaterThanOrEqual(1);
	});
});
