<script lang="ts">
	import { onMount } from 'svelte';
	import BackupSyncDialog from '$lib/components/BackupSyncDialog.svelte';
	import NoteEditor from '$lib/components/NoteEditor.svelte';
	import ReviewDialog from '$lib/components/ReviewDialog.svelte';
	import rawPhases from '$lib/data/backendRoadmap.json';
	import type { BackendPhase, BackendTask } from '$lib/data/types';
	import { studyStore } from '$lib/stores/study.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';

	const STORAGE_KEY = 'pawel_roadmap_v1';
	const PHASES = rawPhases as BackendPhase[];

	let checked = $state<Record<string, boolean>>({});
	let openWeeks = $state<Record<string, boolean>>({ w1: true });
	let openNotes = $state<Record<string, boolean>>({});
	let reviewOpen = $state(false);
	let syncOpen = $state(false);

	function loadLocal() {
		try {
			const raw = localStorage.getItem(STORAGE_KEY);
			if (raw) {
				const s = JSON.parse(raw);
				checked = s.checked || {};
				openWeeks = s.open || { w1: true };
			}
		} catch {
			// Ignore malformed storage
		}
	}

	function saveLocal() {
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify({ checked, open: openWeeks }));
			syncStore.markChecklistChanged(STORAGE_KEY);
		} catch {
			// Ignore quota errors
		}
	}

	onMount(() => {
		loadLocal();
		void studyStore.ensureLoaded();
		const onSyncRestored = () => loadLocal();
		window.addEventListener('os:sync-restored', onSyncRestored);
		return () => window.removeEventListener('os:sync-restored', onSyncRestored);
	});

	const allIds = PHASES.flatMap((p) => p.weeks.flatMap((w) => w.tasks.map((t) => t.id)));
	const doneCount = $derived(allIds.filter((id) => checked[id]).length);
	const overallPct = $derived(allIds.length ? Math.round((doneCount / allIds.length) * 100) : 0);
	const overallColor = $derived(
		overallPct < 40 ? 'var(--fastapi)' : overallPct < 75 ? 'var(--postgres)' : 'var(--devpulse)'
	);

	function toggleTask(id: string) {
		checked = { ...checked, [id]: !checked[id] };
		saveLocal();
	}

	function toggleWeek(id: string) {
		openWeeks = { ...openWeeks, [id]: !openWeeks[id] };
		saveLocal();
	}

	function toggleNote(id: string) {
		openNotes = { ...openNotes, [id]: !openNotes[id] };
	}

	function resetAll() {
		if (!window.confirm('Reset all backend roadmap progress?')) return;
		checked = {};
		saveLocal();
	}

	function makeCardSeed(phase: BackendPhase, weekTitle: string, task: BackendTask) {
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

	const starterCandidates = PHASES.flatMap((p) =>
		p.weeks.flatMap((w) => w.tasks.map((t) => makeCardSeed(p, w.title, t)))
	);

	const jsonLd = `<script type="application/ld+json">${JSON.stringify({
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'WebSite',
				'@id': 'https://os.pawel.in/#website',
				url: 'https://os.pawel.in/',
				name: "Pawel's Trackers Hub",
				inLanguage: 'en'
			},
			{
				'@type': 'ImageObject',
				'@id': 'https://os.pawel.in/backend.html#primaryimage',
				url: 'https://os.pawel.in/assets/og/og-backend.png',
				width: 1200,
				height: 630,
				caption: 'Backend Stack Mastery Roadmap'
			},
			{
				'@type': 'BreadcrumbList',
				'@id': 'https://os.pawel.in/backend.html#breadcrumb',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: 'Hub', item: 'https://os.pawel.in/' },
					{
						'@type': 'ListItem',
						position: 2,
						name: 'Backend Stack Mastery',
						item: 'https://os.pawel.in/backend.html'
					}
				]
			},
			{
				'@type': 'WebPage',
				'@id': 'https://os.pawel.in/backend.html#webpage',
				url: 'https://os.pawel.in/backend.html',
				name: 'Backend Stack Mastery: FastAPI & PostgreSQL 10-Week Plan',
				description:
					'Ten-week backend interview roadmap covering FastAPI production patterns, PostgreSQL SQL fluency, EXPLAIN ANALYZE indexing, SQLAlchemy 2.0, Alembic, asyncpg, Docker, and DevPulse integration.',
				isPartOf: { '@id': 'https://os.pawel.in/#website' },
				primaryImageOfPage: { '@id': 'https://os.pawel.in/backend.html#primaryimage' },
				breadcrumb: { '@id': 'https://os.pawel.in/backend.html#breadcrumb' },
				datePublished: '2026-11-25',
				dateModified: '2026-11-30',
				inLanguage: 'en'
			}
		]
	})}<\/script>`;
</script>

<svelte:head>
	<title>Backend Stack Mastery: FastAPI &amp; PostgreSQL 10-Week Plan</title>
	<meta
		name="description"
		content="Ten-week backend engineering roadmap: FastAPI production patterns, Pydantic v2, PostgreSQL SQL &amp; EXPLAIN ANALYZE indexing, SQLAlchemy 2.0, Alembic, and Docker."
	/>
	<meta name="author" content="Pawel" />
	<meta
		name="robots"
		content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"
	/>
	<meta name="theme-color" content="#0e0f14" />
	<link rel="canonical" href="https://os.pawel.in/backend.html" />
	<meta property="og:type" content="website" />
	<meta property="og:locale" content="en_US" />
	<meta property="og:site_name" content="Pawel's Trackers Hub" />
	<meta property="og:url" content="https://os.pawel.in/backend.html" />
	<meta property="og:title" content="Backend Stack Mastery: FastAPI &amp; PostgreSQL 10-Week Plan" />
	<meta
		property="og:description"
		content="Master FastAPI production architecture, PostgreSQL queries and indexing, SQLAlchemy 2.0, asyncpg pooling, and DevPulse deployment in 10 weeks."
	/>
	<meta property="og:image" content="https://os.pawel.in/assets/og/og-backend.png" />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta
		property="og:image:alt"
		content="Backend Stack Mastery 10-Week FastAPI and PostgreSQL Roadmap card on os.pawel.in"
	/>
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:url" content="https://os.pawel.in/backend.html" />
	<meta
		name="twitter:title"
		content="Backend Stack Mastery: FastAPI &amp; PostgreSQL 10-Week Plan"
	/>
	<meta
		name="twitter:description"
		content="Interactive 10-week backend checklist covering FastAPI, PostgreSQL, SQLAlchemy 2.0, Alembic, Docker, and DevPulse capstone."
	/>
	<meta name="twitter:image" content="https://os.pawel.in/assets/og/og-backend.png" />
	{@html jsonLd}
</svelte:head>

<div class="backend-page">
	<a class="skip-link" href="#main-content">Skip to main content</a>
	<div class="container">
		<header>
			<nav class="top-links" aria-label="Primary">
				<a class="top-link" href="/">All Trackers</a>
				<a class="top-link" href="/interview-questions.html">Interview Questions</a>
				<a class="top-link" href="/ai-product-engineer.html">AI Engineer Roadmap</a>
				<a class="top-link" href="/backend.html" aria-current="page">Backend Stack</a>
				<a class="top-link" href="/auth.html">Auth Mastery</a>
				<a class="top-link" href="/workout.html" data-sveltekit-reload>Workout</a>
				<span class="os-tool-bar" style="margin-left:auto;">
					<button
						type="button"
						class="os-pill-btn os-pill-btn--accent"
						onclick={() => (reviewOpen = true)}
					>
						FSRS <span class="os-badge-count">{studyStore.dueCount}</span>
					</button>
					<button type="button" class="os-pill-btn" onclick={() => (syncOpen = true)}>
						Backup / Sync
					</button>
				</span>
			</nav>

			<div class="header">
				<div class="header-left">
					<div class="header-eyebrow">Pawel · Backend Stack Mastery · 2026</div>
					<h1>Backend Stack Mastery:<br /><em>10 Weeks to Interview-Ready</em></h1>
				</div>
				<div class="overall-progress">
					<div class="overall-pct" style="color:{overallColor}">{overallPct}%</div>
					<div class="overall-label">complete</div>
					<div class="overall-bar">
						<div
							class="overall-bar-fill"
							style="width:{overallPct}%;background:{overallColor}"
						></div>
					</div>
				</div>
			</div>
		</header>

		<main id="main-content" tabindex="-1">
			<section class="intro-card">
				<h2 class="intro-title" id="backend-overview-title">
					FastAPI, PostgreSQL &amp; SQLAlchemy 2.0 Roadmap Overview
				</h2>
				<p class="intro-copy">
					This ten-week backend engineering roadmap builds interview-ready mastery across FastAPI
					production patterns (Pydantic v2, dependency injection, pytest/httpx, Docker Compose),
					PostgreSQL depth (SQL joins, CTEs, window functions, SQLAlchemy 2.0, Alembic migrations,
					EXPLAIN ANALYZE indexing, N+1 fixes, asyncpg pooling, cursor pagination), and full-stack
					Next.js + Railway/Vercel capstone delivery. Jot down Markdown notes or enroll tasks into
					FSRS flashcards directly below.
				</p>
				<div class="tech-pills">
					<span class="tech-pill">FastAPI &amp; Pydantic v2</span>
					<span class="tech-pill">PostgreSQL &amp; Raw SQL</span>
					<span class="tech-pill">EXPLAIN ANALYZE &amp; B-Tree Indexes</span>
					<span class="tech-pill">SQLAlchemy 2.0 &amp; Alembic</span>
					<span class="tech-pill">asyncpg &amp; Cursor Pagination</span>
					<span class="tech-pill">Docker, pytest &amp; httpx</span>
					<span class="tech-pill">Next.js, Railway &amp; Vercel</span>
				</div>
			</section>

			<nav class="phase-nav" aria-label="Jump to backend roadmap phases">
				{#each PHASES as phase}
					{@const pIds = phase.weeks.flatMap((w) => w.tasks.map((t) => t.id))}
					{@const pDone = pIds.filter((id) => checked[id]).length}
					<a class="phase-link" href={`#phase-${phase.phase}`}>
						<span class="phase-link-kicker">Phase {phase.phase} · {phase.range}</span>
						<span class="phase-link-title">{phase.title}</span>
						<span class="phase-link-meta">{phase.summary} {pDone}/{pIds.length} complete.</span>
					</a>
				{/each}
			</nav>

			<div id="roadmap">
				{#each PHASES as phase}
					{@const pIds = phase.weeks.flatMap((w) => w.tasks.map((t) => t.id))}
					{@const pDone = pIds.filter((id) => checked[id]).length}
					{@const pPct = pIds.length ? (pDone / pIds.length) * 100 : 0}
					<section class="phase" id={`phase-${phase.phase}`}>
						<div class="phase-header">
							<span class="phase-num">PHASE {phase.phase}</span>
							<h2 class={`phase-title c-${phase.color}`}>{phase.title}</h2>
							<span class="phase-wks">{phase.range} · {pDone}/{pIds.length}</span>
						</div>
						<p class="phase-summary">{phase.summary}</p>
						<div class="phase-progress-bar">
							<div class={`phase-progress-fill fill-${phase.color}`} style="width:{pPct}%"></div>
						</div>

						{#each phase.weeks as week}
							{@const wDone = week.tasks.filter((t) => checked[t.id]).length}
							{@const wPct = week.tasks.length ? (wDone / week.tasks.length) * 100 : 0}
							{@const allDone = wDone === week.tasks.length && week.tasks.length > 0}
							{@const isOpen = Boolean(openWeeks[week.id])}
							<div class="week" class:open={isOpen} class:all-done={allDone}>
								<h3 class="week-heading">
									<button
										type="button"
										class="week-header"
										aria-expanded={isOpen}
										onclick={() => toggleWeek(week.id)}
									>
										<span class="week-tag">{week.tag}</span>
										<span class="week-title">{week.title}</span>
										<div class="week-mini-bar">
											<div class={`week-mini-fill fill-${phase.color}`} style="width:{wPct}%"></div>
										</div>
										<span class="week-stats">{wDone}/{week.tasks.length}</span>
										<span class="week-chevron" aria-hidden="true">▾</span>
									</button>
								</h3>
								{#if isOpen}
									<div class="week-body" style="display:block;">
										{#each week.tasks as t}
											{@const ic = Boolean(checked[t.id])}
											{@const noteKey = `page:backend:${t.id}`}
											{@const hasN = studyStore.hasNote(noteKey)}
											{@const noteOpen = Boolean(openNotes[t.id])}
											<div class="task-wrap">
												<div class="task" class:checked={ic}>
													<button
														type="button"
														class="task-toggle"
														aria-pressed={ic}
														onclick={() => toggleTask(t.id)}
													>
														<span class="task-cb" aria-hidden="true"></span>
														<span class="task-text">{t.text}</span>
													</button>
													{#if t.badge}
														<span class={`badge badge-${t.badge}`}>{t.badge}</span>
													{/if}
													<button
														type="button"
														class="os-note-btn"
														aria-expanded={noteOpen}
														onclick={() => toggleNote(t.id)}
													>
														{hasN ? 'Note •' : 'Note'}
													</button>
												</div>
												{#if noteOpen}
													<NoteEditor
														{noteKey}
														scope="page"
														page="backend"
														title={t.text}
														cardSeed={makeCardSeed(phase, week.title, t)}
														compact={true}
													/>
												{/if}
											</div>
										{/each}
									</div>
								{/if}
							</div>
						{/each}
					</section>
				{/each}
			</div>

			<div class="apply-banner">
				<div class="apply-dot" aria-hidden="true"></div>
				<div class="apply-text">
					<strong>Start applying end of Week 7.</strong> Startup pipelines move slow — you'll interview
					when DevPulse is live. Don't wait for perfect.
				</div>
			</div>

			<button type="button" class="reset-btn" onclick={resetAll}>↺ reset all progress</button>
		</main>

		<footer class="footer">
			<div>3–4 hrs/day · no tutorials after week 1 · live URL = done, not "I finished the code"</div>
			<nav class="footer-links" aria-label="Footer">
				<a href="/">Hub</a>
				<a href="/interview-questions.html">Interview Questions</a>
				<a href="/ai-product-engineer.html">AI Engineer</a>
				<a href="/auth.html">Auth Mastery</a>
				<a href="/workout.html" data-sveltekit-reload>Workout</a>
			</nav>
		</footer>
	</div>
</div>

<ReviewDialog
	open={reviewOpen}
	onClose={() => (reviewOpen = false)}
	{starterCandidates}
/>
<BackupSyncDialog open={syncOpen} onClose={() => (syncOpen = false)} onRestored={loadLocal} />

<style>
	.backend-page {
		--type-scale: 1.25;
		--bg: #0e0f14;
		--surface: rgba(26, 30, 40, 0.62);
		--surface2: rgba(31, 36, 48, 0.78);
		--border: rgba(255, 255, 255, 0.14);
		--text: #f8f4ee;
		--muted: rgba(248, 244, 238, 0.68);
		--dim: rgba(255, 255, 255, 0.08);
		--fastapi: #79d9f7;
		--postgres: #9ba8ff;
		--devpulse: #ffbe6f;
		--done-text: rgba(248, 244, 238, 0.42);
		position: relative;
		isolation: isolate;
		background:
			radial-gradient(circle at 18% 18%, rgba(255, 216, 155, 0.36), transparent 22%),
			radial-gradient(circle at 82% 16%, rgba(238, 120, 78, 0.26), transparent 18%),
			radial-gradient(circle at 50% 78%, rgba(100, 129, 188, 0.24), transparent 24%),
			linear-gradient(180deg, #8f9ca3 0%, #52564f 32%, #1a2024 100%);
		color: var(--text);
		font-family: var(--os-font-sans);
		line-height: 1.5;
		min-height: 100vh;
		min-height: 100dvh;
		overflow-wrap: break-word;
		padding: 2.25rem 1.25rem max(4rem, env(safe-area-inset-bottom, 0px));
	}

	.backend-page *,
	.backend-page *::before,
	.backend-page *::after {
		box-sizing: border-box;
	}

	.container {
		position: relative;
		z-index: 1;
		max-width: 50rem;
		margin-inline: auto;
		padding: clamp(1.25rem, 3.5vw, 1.875rem);
		border-radius: 34px;
		background: linear-gradient(180deg, rgba(118, 100, 80, 0.46), rgba(46, 43, 45, 0.44));
		border: 1px solid rgba(255, 255, 255, 0.14);
		box-shadow:
			0 30px 80px rgba(0, 0, 0, 0.34),
			inset 0 1px 0 rgba(255, 255, 255, 0.18);
		backdrop-filter: blur(26px) saturate(130%);
		-webkit-backdrop-filter: blur(26px) saturate(130%);
	}

	.skip-link {
		position: absolute;
		left: 1rem;
		top: -4rem;
		padding: 0.55rem 0.9rem;
		background: var(--fastapi);
		color: #04110d;
		font-size: calc(0.625rem * var(--type-scale));
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		text-decoration: none;
		border-radius: 999px;
		z-index: 20;
	}
	.skip-link:focus {
		top: 0.75rem;
	}

	.top-links {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 1.5rem;
	}

	.top-link {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.25rem;
		padding: 0.45rem 0.875rem;
		border-radius: 999px;
		border: 1px solid rgba(255, 255, 255, 0.16);
		background: rgba(24, 28, 38, 0.66);
		color: rgba(248, 244, 238, 0.75);
		font-size: calc(0.58rem * var(--type-scale));
		letter-spacing: 0.08em;
		text-transform: uppercase;
		text-decoration: none;
	}

	.top-link:hover,
	.top-link[aria-current='page'] {
		color: var(--text);
		border-color: rgba(121, 217, 247, 0.48);
		background: rgba(31, 36, 48, 0.86);
	}

	.header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		margin-bottom: 2rem;
		gap: 1.25rem;
		flex-wrap: wrap;
	}

	.header-left {
		flex: 1 1 14rem;
		min-width: 0;
	}

	.header-eyebrow {
		font-size: calc(0.5625rem * var(--type-scale));
		letter-spacing: 0.22em;
		text-transform: uppercase;
		color: var(--muted);
		margin-bottom: 0.5rem;
	}

	.header h1 {
		margin: 0;
		font-family: var(--os-font-sans);
		letter-spacing: -0.03em;
		font-size: clamp(1.85rem, 1.2rem + 2.8vw, 2.75rem);
		font-weight: 700;
		line-height: 1.15;
	}

	.header h1 em {
		font-style: italic;
		color: var(--fastapi);
	}

	.overall-progress {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 26px;
		padding: 0.9rem 1.15rem;
		min-width: 9.5rem;
		text-align: right;
		flex-shrink: 0;
	}

	.overall-pct {
		font-size: calc(2.25rem * var(--type-scale));
		line-height: 1;
	}
	.overall-label {
		font-size: calc(0.5625rem * var(--type-scale));
		color: var(--muted);
		letter-spacing: 0.15em;
		text-transform: uppercase;
		margin-top: 0.25rem;
	}

	.overall-bar,
	.phase-progress-bar,
	.week-mini-bar {
		height: 4px;
		border-radius: 999px;
		background: var(--dim);
		overflow: hidden;
	}
	.overall-bar {
		margin-top: 0.625rem;
	}
	.phase-progress-bar {
		margin-bottom: 1rem;
	}
	.week-mini-bar {
		width: 2.75rem;
		flex-shrink: 0;
	}
	.overall-bar-fill,
	.phase-progress-fill,
	.week-mini-fill {
		height: 100%;
		border-radius: 999px;
		transition: width 0.4s ease;
	}

	.fill-fastapi {
		background: var(--fastapi);
	}
	.fill-postgres {
		background: var(--postgres);
	}
	.fill-devpulse {
		background: var(--devpulse);
	}

	.intro-card {
		border: 1px solid var(--border);
		border-radius: 26px;
		background: var(--surface);
		padding: 1rem 1.125rem;
		margin-bottom: 1.125rem;
	}
	.intro-title {
		font-size: calc(0.625rem * var(--type-scale));
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--fastapi);
		margin: 0 0 0.625rem;
	}
	.intro-copy {
		font-size: calc(0.6875rem * var(--type-scale));
		line-height: 1.75;
		color: var(--muted);
		margin: 0;
	}

	.tech-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin-top: 0.75rem;
	}
	.tech-pill {
		font-size: calc(0.55rem * var(--type-scale));
		padding: 0.25rem 0.6rem;
		border-radius: 999px;
		border: 1px solid rgba(255, 255, 255, 0.12);
		background: rgba(14, 15, 20, 0.45);
		color: rgba(248, 244, 238, 0.78);
	}

	.phase-nav {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 13.5rem), 1fr));
		gap: 0.625rem;
		margin-bottom: 1.75rem;
	}
	.phase-link {
		display: block;
		padding: 0.875rem 1rem;
		border-radius: 24px;
		border: 1px solid var(--border);
		background: var(--surface);
		text-decoration: none;
	}
	.phase-link-kicker {
		display: block;
		font-size: calc(0.5rem * var(--type-scale));
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--muted);
		margin-bottom: 0.35rem;
	}
	.phase-link-title {
		display: block;
		font-size: calc(0.6875rem * var(--type-scale));
		font-weight: 600;
		color: var(--text);
		margin-bottom: 0.3rem;
	}
	.phase-link-meta {
		display: block;
		color: var(--muted);
		font-size: calc(0.5625rem * var(--type-scale));
		line-height: 1.6;
	}

	.phase {
		margin-bottom: 2.25rem;
		scroll-margin-top: 1rem;
	}
	.phase-header {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.75rem;
		padding: 0 0.25rem 0.75rem;
		border-bottom: 1px solid rgba(255, 255, 255, 0.1);
		margin-bottom: 0.35rem;
	}
	.phase-num {
		font-size: calc(0.5625rem * var(--type-scale));
		color: var(--muted);
		letter-spacing: 0.2em;
	}
	.phase-title {
		margin: 0;
		font-size: calc(1rem * var(--type-scale));
		font-weight: 700;
	}
	.c-fastapi {
		color: var(--fastapi);
	}
	.c-postgres {
		color: var(--postgres);
	}
	.c-devpulse {
		color: var(--devpulse);
	}
	.phase-wks {
		font-size: calc(0.5625rem * var(--type-scale));
		color: var(--muted);
		margin-left: auto;
	}
	.phase-summary {
		margin: 0.4rem 0 0.875rem;
		color: var(--muted);
		font-size: calc(0.625rem * var(--type-scale));
		line-height: 1.75;
	}

	.week {
		border: 1px solid var(--border);
		border-radius: 26px;
		margin-bottom: 0.5rem;
		overflow: hidden;
		background: var(--surface);
	}
	.week.all-done {
		border-color: rgba(121, 217, 247, 0.28);
	}
	.week-heading {
		margin: 0;
		font: inherit;
	}
	.week-header {
		width: 100%;
		border: 0;
		font: inherit;
		color: inherit;
		text-align: left;
		display: flex;
		align-items: center;
		gap: 0.625rem;
		padding: 0.75rem 0.95rem;
		cursor: pointer;
		background: transparent;
	}
	.week-header:hover {
		background: var(--surface2);
	}
	.week-tag {
		font-size: calc(0.5625rem * var(--type-scale));
		letter-spacing: 0.1em;
		color: var(--muted);
		min-width: 2.3rem;
		flex-shrink: 0;
	}
	.week-title {
		font-size: calc(0.71875rem * var(--type-scale));
		font-weight: 500;
		flex: 1 1 0;
		min-width: 0;
	}
	.week-stats {
		font-size: calc(0.625rem * var(--type-scale));
		color: var(--muted);
		white-space: nowrap;
	}
	.week-chevron {
		font-size: calc(0.5rem * var(--type-scale));
		color: var(--muted);
		transition: transform 0.2s ease;
	}
	.week.open .week-chevron {
		transform: rotate(180deg);
	}
	.week-body {
		padding: 0.25rem 0.95rem 0.75rem;
		border-top: 1px solid rgba(255, 255, 255, 0.08);
	}

	.task-wrap {
		border-bottom: 1px solid rgba(255, 255, 255, 0.06);
		padding-bottom: 0.35rem;
	}
	.task-wrap:last-child {
		border-bottom: none;
	}

	.task {
		display: flex;
		align-items: flex-start;
		gap: 0.55rem;
		padding: 0.65rem 0 0.3rem;
	}

	.task-toggle {
		flex: 1 1 0;
		min-width: 0;
		border: 0;
		background: transparent;
		font: inherit;
		color: inherit;
		text-align: left;
		display: flex;
		align-items: flex-start;
		gap: 0.65rem;
		padding: 0;
		cursor: pointer;
	}

	.task-cb {
		width: 1.125rem;
		height: 1.125rem;
		border-radius: 999px;
		border: 1px solid rgba(255, 255, 255, 0.28);
		background: rgba(255, 255, 255, 0.04);
		flex-shrink: 0;
		margin-top: 0.125rem;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.7rem;
		font-weight: 700;
		color: transparent;
	}
	.task.checked .task-cb {
		background: var(--fastapi);
		border-color: var(--fastapi);
		color: #000;
	}
	.task.checked .task-cb::after {
		content: '✓';
	}
	.task-text {
		font-size: calc(0.6875rem * var(--type-scale));
		color: rgba(248, 244, 238, 0.92);
		line-height: 1.55;
		flex: 1 1 0;
		min-width: 0;
	}
	.task.checked .task-text {
		color: var(--done-text);
		text-decoration: line-through;
	}

	.badge {
		font-size: calc(0.5rem * var(--type-scale));
		padding: 0.15rem 0.45rem;
		border-radius: 999px;
		letter-spacing: 0.06em;
		white-space: nowrap;
		flex-shrink: 0;
		margin-top: 0.15rem;
		text-transform: uppercase;
	}
	.badge-output {
		color: var(--devpulse);
		border: 1px solid rgba(255, 190, 111, 0.3);
		background: rgba(255, 190, 111, 0.08);
	}
	.badge-resource {
		color: var(--postgres);
		border: 1px solid rgba(155, 168, 255, 0.3);
		background: rgba(155, 168, 255, 0.08);
	}
	.badge-exit {
		color: var(--fastapi);
		border: 1px solid rgba(121, 217, 247, 0.3);
		background: rgba(121, 217, 247, 0.08);
	}

	.apply-banner {
		border: 1px solid var(--border);
		border-radius: 26px;
		padding: 0.9rem 1rem;
		margin: 1.75rem 0 1.5rem;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		background: var(--surface);
	}
	.apply-dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--devpulse);
		flex-shrink: 0;
	}
	.apply-text {
		font-size: calc(0.65625rem * var(--type-scale));
		color: var(--muted);
		line-height: 1.65;
	}
	.apply-text strong {
		color: var(--devpulse);
		font-weight: 600;
	}

	.reset-btn {
		font-family: var(--os-font-sans);
		font-size: calc(0.5625rem * var(--type-scale));
		letter-spacing: 0.1em;
		text-transform: uppercase;
		padding: 0.7rem 1.15rem;
		border-radius: 999px;
		background: rgba(24, 28, 38, 0.72);
		border: 1px solid rgba(255, 255, 255, 0.16);
		color: rgba(248, 244, 238, 0.8);
		cursor: pointer;
		display: block;
		margin: 0 auto 2.5rem;
	}

	.footer {
		border-top: 1px solid rgba(255, 255, 255, 0.08);
		padding-top: 1.125rem;
		font-size: calc(0.5625rem * var(--type-scale));
		color: rgba(248, 244, 238, 0.56);
		text-align: center;
	}
	.footer-links {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.5rem 1rem;
		margin-top: 0.35rem;
	}
	.footer-links a {
		color: rgba(248, 244, 238, 0.72);
		text-decoration: none;
	}
</style>
