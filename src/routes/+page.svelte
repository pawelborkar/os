<script lang="ts">
	import { onMount } from 'svelte';
	import BackupSyncDialog from '$lib/components/BackupSyncDialog.svelte';
	import ReviewDialog from '$lib/components/ReviewDialog.svelte';
	import { ALL_STARTER_CANDIDATES } from '$lib/srs/packs';
	import { studyStore } from '$lib/stores/study.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';

	const IQ_TOTAL_UNIQUE = 591;
	const AI_TOTAL_ACTIVE = 30;
	const AUTH_TOTAL = 50;
	const BACKEND_TOTAL = 59;
	const WORKOUT_TOTAL = 41;
	const ALL_TOTAL = IQ_TOTAL_UNIQUE + AI_TOTAL_ACTIVE + AUTH_TOTAL + BACKEND_TOTAL + WORKOUT_TOTAL;

	let reviewOpen = $state(false);
	let reviewTab = $state<'review' | 'deck' | 'stats'>('review');
	let syncOpen = $state(false);

	function openReview(tab: 'review' | 'deck' | 'stats' = 'review') {
		reviewTab = tab;
		reviewOpen = true;
	}

	const reviewStats = $derived(studyStore.reviewStats);
	const estMinutes = $derived(Math.max(1, Math.ceil(studyStore.dueCount * 0.4)));

	let iqDone = $state(0);
	let aiDone = $state(0);
	let authDone = $state(0);
	let backendDone = $state(0);
	let workoutDone = $state(0);
	let workoutWeek = $state(7);

	function safeParse<T>(key: string): T | null {
		try {
			const raw = localStorage.getItem(key);
			return raw ? (JSON.parse(raw) as T) : null;
		} catch {
			return null;
		}
	}

	function readHubTelemetry() {
		if (typeof window === 'undefined') return;

		const iq = safeParse<Record<string, unknown>>('cr-roadmap-checks-v1');
		iqDone = iq
			? Math.min(IQ_TOTAL_UNIQUE, Object.values(iq).filter((v) => v === true).length)
			: 0;

		const ai = safeParse<Record<string, { status?: string }>>('roadmap-state');
		aiDone = ai
			? Math.min(
					AI_TOTAL_ACTIVE,
					Object.values(ai).filter((entry) => entry?.status === 'done').length
				)
			: 0;

		const auth = safeParse<{ checked?: Record<string, boolean> }>('auth_checklist_v1');
		authDone = auth?.checked
			? Math.min(AUTH_TOTAL, Object.values(auth.checked).filter(Boolean).length)
			: 0;

		const backend = safeParse<{ checked?: Record<string, boolean> }>('pawel_roadmap_v1');
		backendDone = backend?.checked
			? Math.min(BACKEND_TOTAL, Object.values(backend.checked).filter(Boolean).length)
			: 0;

		const workout = safeParse<{
			currentWeek?: number;
			weeks?: Record<string, Record<string, boolean>>;
		}>('training_log_v3');
		const wk = workout?.currentWeek && workout.currentWeek > 0 ? workout.currentWeek : 7;
		workoutWeek = wk;
		const wkMap = workout?.weeks?.[`week_${wk}`];
		workoutDone = wkMap
			? Math.min(WORKOUT_TOTAL, Object.values(wkMap).filter(Boolean).length)
			: 0;
	}

	const iqPct = $derived(Math.round((iqDone / IQ_TOTAL_UNIQUE) * 100));
	const aiPct = $derived(Math.round((aiDone / AI_TOTAL_ACTIVE) * 100));
	const authPct = $derived(Math.round((authDone / AUTH_TOTAL) * 100));
	const backendPct = $derived(Math.round((backendDone / BACKEND_TOTAL) * 100));
	const workoutPct = $derived(Math.round((workoutDone / WORKOUT_TOTAL) * 100));
	const totalDone = $derived(iqDone + aiDone + authDone + backendDone + workoutDone);
	const overallPct = $derived(Math.round((totalDone / ALL_TOTAL) * 100));

	onMount(() => {
		readHubTelemetry();
		void studyStore.ensureLoaded();
		const onRefresh = () => readHubTelemetry();
		window.addEventListener('os:sync-restored', onRefresh);
		window.addEventListener('storage', onRefresh);
		return () => {
			window.removeEventListener('os:sync-restored', onRefresh);
			window.removeEventListener('storage', onRefresh);
		};
	});

	const jsonLd = `<script type="application/ld+json">${JSON.stringify({
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'Person',
				'@id': 'https://os.pawel.in/#person',
				name: 'Pawel',
				url: 'https://os.pawel.in/'
			},
			{
				'@type': 'WebSite',
				'@id': 'https://os.pawel.in/#website',
				url: 'https://os.pawel.in/',
				name: "Pawel's Trackers Hub",
				inLanguage: 'en',
				publisher: { '@id': 'https://os.pawel.in/#person' }
			},
			{
				'@type': 'ImageObject',
				'@id': 'https://os.pawel.in/#primaryimage',
				url: 'https://os.pawel.in/assets/og/og-hub.png',
				width: 1200,
				height: 630,
				caption: 'Engineering Roadmaps & Interview Trackers Hub'
			},
			{
				'@type': 'BreadcrumbList',
				'@id': 'https://os.pawel.in/#breadcrumb',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: 'Hub', item: 'https://os.pawel.in/' }
				]
			},
			{
				'@type': 'ItemList',
				'@id': 'https://os.pawel.in/#trackers',
				name: 'Interactive Engineering & Training Trackers',
				numberOfItems: 5,
				itemListElement: [
					{
						'@type': 'ListItem',
						position: 1,
						name: 'JS, React, DSA, Python & AI Interview Questions',
						url: 'https://os.pawel.in/interview-questions.html',
						description:
							'Interactive practice library covering JavaScript theory and output quizzes, React hooks, frontend machine coding, MeetaPro FG300, Blind 75 & NeetCode 150 DSA, Python, FastAPI, PostgreSQL, RAG, and system design.'
					},
					{
						'@type': 'ListItem',
						position: 2,
						name: 'AI Product Engineer Roadmap',
						url: 'https://os.pawel.in/ai-product-engineer.html',
						description:
							'Six-week startup job search and shipping roadmap for building DevPulse with FastAPI, Claude/OpenAI APIs, and React or SvelteKit.'
					},
					{
						'@type': 'ListItem',
						position: 3,
						name: 'Auth Mastery Checklist',
						url: 'https://os.pawel.in/auth.html',
						description:
							'Authentication study checklist covering JWT internals, bcrypt/Argon2 password hashing, refresh token rotation, httpOnly cookies, CSRF/XSS defenses, and production edge cases.'
					},
					{
						'@type': 'ListItem',
						position: 4,
						name: 'Backend Stack Mastery',
						url: 'https://os.pawel.in/backend.html',
						description:
							'Ten-week backend interview roadmap focused on FastAPI production patterns, PostgreSQL indexing and EXPLAIN ANALYZE, SQLAlchemy 2.0, Alembic, Docker, and DevPulse integration.'
					},
					{
						'@type': 'ListItem',
						position: 5,
						name: 'Workout Program Tracker',
						url: 'https://os.pawel.in/workout.html',
						description:
							'Seven-day body recomposition workout tracker with exercise stopwatches, rest countdown timers, RIR progression rules, and weekly history.'
					}
				]
			},
			{
				'@type': 'CollectionPage',
				'@id': 'https://os.pawel.in/#webpage',
				url: 'https://os.pawel.in/',
				name: 'Engineering Roadmaps & Interview Trackers | Pawel',
				description:
					'Landing hub linking to interactive, mobile-responsive trackers for JavaScript, React, machine coding, DSA, Python, FastAPI, PostgreSQL, authentication security, applied AI, and workout programming.',
				isPartOf: { '@id': 'https://os.pawel.in/#website' },
				author: { '@id': 'https://os.pawel.in/#person' },
				primaryImageOfPage: { '@id': 'https://os.pawel.in/#primaryimage' },
				breadcrumb: { '@id': 'https://os.pawel.in/#breadcrumb' },
				mainEntity: { '@id': 'https://os.pawel.in/#trackers' },
				datePublished: '2026-11-25',
				dateModified: '2026-11-30',
				inLanguage: 'en'
			},
			{
				'@type': 'FAQPage',
				'@id': 'https://os.pawel.in/#faq',
				mainEntity: [
					{
						'@type': 'Question',
						name: 'How is progress, notes, and spaced repetition saved across these trackers?',
						acceptedAnswer: {
							'@type': 'Answer',
							text: 'Every tracker saves progress locally in your browser (localStorage + IndexedDB via Dexie.js for Markdown notes and FSRS flashcard schedules), with full JSON/Markdown/Anki export and optional Google/GitHub OAuth sync via Cloudflare D1.'
						}
					},
					{
						'@type': 'Question',
						name: 'Which technologies and interview rounds are covered in the hub?',
						acceptedAnswer: {
							'@type': 'Answer',
							text: 'The trackers cover JavaScript theory and output quizzes, React hooks and reconciliation, frontend machine coding, MeetaPro FG300, Blind 75 and NeetCode 150 DSA, Python and FastAPI, PostgreSQL indexing and EXPLAIN ANALYZE, JWT and refresh-token authentication, Applied AI/RAG, and distributed system design.'
						}
					},
					{
						'@type': 'Question',
						name: 'In what order should I follow the backend, auth, and AI product engineer roadmaps?',
						acceptedAnswer: {
							'@type': 'Answer',
							text: 'Start with the Auth Mastery Checklist alongside Week 1 of Backend Stack Mastery to master JWTs, hashing, and FastAPI patterns, then execute the 6-week AI Product Engineer Roadmap to ship DevPulse while running daily drills in Interview Questions.'
						}
					}
				]
			}
		]
	})}<\/script>`;
</script>

<svelte:head>
	<title>Engineering Roadmaps &amp; Interview Trackers | Pawel</title>
	<meta
		name="description"
		content="Interactive developer interview question banks, FastAPI &amp; PostgreSQL backend roadmaps, JWT auth security checklists, AI engineer plans, personal Markdown notes, FSRS flashcards, and workout logs."
	/>
	<meta name="author" content="Pawel" />
	<meta
		name="robots"
		content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"
	/>
	<meta name="theme-color" content="#0d0e11" />
	<link rel="canonical" href="https://os.pawel.in/" />
	<meta property="og:type" content="website" />
	<meta property="og:locale" content="en_US" />
	<meta property="og:site_name" content="Pawel's Trackers Hub" />
	<meta property="og:url" content="https://os.pawel.in/" />
	<meta property="og:title" content="Engineering Roadmaps &amp; Interview Trackers | Pawel" />
	<meta
		property="og:description"
		content="Interactive roadmaps, Markdown notes, and FSRS flashcards for JavaScript, React, Python, FastAPI, PostgreSQL, JWT authentication, Applied AI, and strength training."
	/>
	<meta property="og:image" content="https://os.pawel.in/assets/og/og-hub.png" />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta
		property="og:image:alt"
		content="Engineering Roadmaps and Interview Trackers Hub overview card on os.pawel.in"
	/>
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:url" content="https://os.pawel.in/" />
	<meta name="twitter:title" content="Engineering Roadmaps &amp; Interview Trackers | Pawel" />
	<meta
		name="twitter:description"
		content="Quick links to JavaScript, React, FastAPI, PostgreSQL, JWT auth, AI product engineering, and workout trackers."
	/>
	<meta name="twitter:image" content="https://os.pawel.in/assets/og/og-hub.png" />
	<meta
		name="twitter:image:alt"
		content="Engineering Roadmaps and Interview Trackers Hub overview card on os.pawel.in"
	/>
	{@html jsonLd}
</svelte:head>

<div class="hub-page">
	<div class="page-wallpaper" aria-hidden="true"></div>
	<a class="skip-link" href="#main-content">Skip to main content</a>
	<div class="shell">
		<header>
			<nav class="top-nav" aria-label="Primary">
				<a class="nav-pill" href="/" aria-current="page">Hub</a>
				<a class="nav-pill" href="/interview-questions.html">Interview Questions</a>
				<a class="nav-pill" href="/ai-product-engineer.html">AI Engineer Roadmap</a>
				<a class="nav-pill" href="/backend.html">Backend Stack</a>
				<a class="nav-pill" href="/auth.html">Auth Mastery</a>
				<a class="nav-pill" href="/workout.html" data-sveltekit-reload>Workout Program</a>
				<span class="os-tool-bar" style="margin-left:auto;">
					<button
						type="button"
						class="os-pill-btn os-pill-btn--accent"
						onclick={() => openReview('review')}
						title="Daily Review flashcards powered by FSRS"
					>
						Daily Review <span class="os-badge-count">{studyStore.dueCount}</span>
					</button>
					<button type="button" class="os-pill-btn" onclick={() => (syncOpen = true)}>
						Backup / Cloud Sync
					</button>
				</span>
			</nav>

			<section class="hero" aria-label="Workspace overview and live telemetry">
				<div class="hero-grid">
					<div class="hero-copy">
						<div class="eyebrow">Local-First Engineering OS · os.pawel.in</div>
						<h1>Master the stack.<br />Retain every concept.</h1>
						<p class="hero-sub">
							Five focused workspaces for interview drills, backend architecture, auth security,
							AI product shipping, and strength training—with inline Markdown notes, FSRS-5 spaced
							repetition, and zero account wall.
						</p>
						<div class="hero-actions">
							<a class="cta-primary" href="/interview-questions.html">
								{iqDone > 0 ? 'Continue Drilling · 773 Questions' : 'Start Interview Bank · 773 Drills'}
								<span aria-hidden="true">→</span>
							</a>
							{#if studyStore.dueCount > 0}
								<button type="button" class="cta-secondary" onclick={() => openReview('review')}>
									Daily Review · {studyStore.dueCount} Due (~{estMinutes}m)
								</button>
							{:else if studyStore.enrolledCount === 0}
								<button type="button" class="cta-secondary" onclick={() => openReview('deck')}>
									Pick Daily Review Pack
								</button>
							{:else}
								<a class="cta-secondary" href="/ai-product-engineer.html">
									Open 6-Week AI Roadmap
								</a>
							{/if}
						</div>
					</div>

					<aside class="telemetry-panel" aria-label="Live workspace telemetry">
						<div class="telemetry-head">
							<span class="telemetry-kicker">OS Telemetry</span>
							<button type="button" class="telemetry-sync-pill" onclick={() => (syncOpen = true)}>
								<span class="sync-indicator" class:is-online={Boolean(syncStore.user)} aria-hidden="true"></span>
								{#if syncStore.user}
									Synced · @{syncStore.user.login}
								{:else}
									Local IndexedDB · Sync
								{/if}
							</button>
						</div>

						<div class="telemetry-readiness">
							<div class="readiness-row">
								<span class="readiness-pct">{overallPct}%</span>
								<span class="readiness-meta">
									<strong>{totalDone}</strong> / {ALL_TOTAL} milestones complete
								</span>
							</div>
							<progress
								class="os-progress os-progress--hero"
								value={totalDone}
								max={ALL_TOTAL}
								aria-label="Overall completion across all five trackers"
							></progress>
						</div>

						<div class="telemetry-kpis">
							<div class="kpi-tile">
								<span class="kpi-val">{studyStore.noteCount}</span>
								<span class="kpi-lbl">Markdown Notes</span>
							</div>
							<div class="kpi-tile">
								<span class="kpi-val">{studyStore.dueCount}</span>
								<span class="kpi-lbl">Due ({studyStore.cardsByKey.size} in deck)</span>
							</div>
							<div class="kpi-tile">
								<span class="kpi-val">{workoutPct}%</span>
								<span class="kpi-lbl">Week {String(workoutWeek).padStart(2, '0')} Training</span>
							</div>
						</div>
					</aside>
				</div>

				<div class="usp-strip" aria-label="Core capabilities">
					<div class="usp-item">
						<span class="usp-num">01</span>
						<div>
							<div class="usp-title">Zero-Friction Local-First</div>
							<p class="usp-copy">Instant load from IndexedDB &amp; localStorage. Works offline with no signup gate.</p>
						</div>
					</div>
					<div class="usp-item">
						<span class="usp-num">02</span>
						<div>
							<div class="usp-title">Built-in Daily Review (FSRS)</div>
							<p class="usp-copy">Enroll any question, auth trap, or SQL rule into spaced repetition in one click.</p>
						</div>
					</div>
					<div class="usp-item">
						<span class="usp-num">03</span>
						<div>
							<div class="usp-title">Notes &amp; Multi-Device Sync</div>
							<p class="usp-copy">Syntax-highlighted Markdown notes with Google &amp; GitHub OAuth + Cloudflare D1 delta sync.</p>
						</div>
					</div>
				</div>
			</section>
		</header>

		<main id="main-content" tabindex="-1">
			<section class="daily-review-banner" aria-label="Daily Review status">
				<div class="daily-review-copy">
					<span class="daily-review-kicker">Daily Review · FSRS Spaced Repetition</span>
					{#if studyStore.dueCount > 0}
						<h2>{studyStore.dueCount} card{studyStore.dueCount === 1 ? '' : 's'} due today (~{estMinutes} min)</h2>
						<p>
							{reviewStats.newCount} new · {reviewStats.learningCount} learning ·
							{Math.max(0, studyStore.dueCount - reviewStats.newCount - reviewStats.learningCount)}
							review
							{#if reviewStats.streakDays > 0}
								· {reviewStats.streakDays}d streak
							{/if}
						</p>
					{:else if studyStore.enrolledCount === 0}
						<h2>Build lasting interview recall in 3 minutes a day</h2>
						<p>
							Your Daily Review deck is empty. Enroll a curated topic pack or click
							<strong>+ Review</strong> on any question.
						</p>
					{:else}
						<h2>All caught up across {studyStore.enrolledCount} enrolled cards</h2>
						<p>
							Next review: <strong>{reviewStats.nextDueText}</strong>
							{#if reviewStats.reviewedToday > 0}
								· {reviewStats.reviewedToday} reviewed today
							{/if}
							{#if reviewStats.streakDays > 0}
								· {reviewStats.streakDays}d streak
							{/if}
						</p>
					{/if}
				</div>
				<div class="daily-review-actions">
					{#if studyStore.dueCount > 0}
						<button type="button" class="cta-primary" onclick={() => openReview('review')}>
							Start Daily Review <span aria-hidden="true">→</span>
						</button>
					{:else if studyStore.enrolledCount === 0}
						<button type="button" class="cta-primary" onclick={() => openReview('deck')}>
							Pick a Topic Pack <span aria-hidden="true">→</span>
						</button>
					{:else}
						<button type="button" class="cta-primary" onclick={() => openReview('stats')}>
							Stats &amp; Study Ahead <span aria-hidden="true">→</span>
						</button>
					{/if}
					<button type="button" class="cta-secondary" onclick={() => openReview('deck')}>
						Deck &amp; Packs ({studyStore.enrolledCount})
					</button>
				</div>
			</section>

			<section class="cards" aria-label="Active workspaces">
				<div class="cards-header">
					<h2 class="cards-heading">Active Workspaces</h2>
					<span class="cards-sub">Pick up where you left off across any track</span>
				</div>

				<a class="card card-featured tone-emerald" href="/interview-questions.html">
					<div class="card-top">
						<span class="card-tag">Interview Practice · 67 Modules</span>
						<span class="card-stat">{iqDone} / {IQ_TOTAL_UNIQUE} unique · {iqPct}%</span>
					</div>
					<div class="card-split">
						<div class="card-main">
							<h3>JS, React, DSA, Python, Postgres &amp; Applied AI Bank</h3>
							<p>
								773 interactive theory, output prediction, machine coding, Blind 75 &amp; NeetCode 150
								drills, FastAPI, PostgreSQL indexing, RAG, and system design challenges.
							</p>
						</div>
						<div class="card-progress-wrap">
							<div class="card-progress-labels">
								<span>Unique drills solved</span>
								<span>{iqPct}%</span>
							</div>
							<progress
								class="os-progress"
								value={iqDone}
								max={IQ_TOTAL_UNIQUE}
								aria-label="Interview questions progress"
							></progress>
						</div>
					</div>
					<div class="card-bottom">
						<div class="card-meta">
							<span class="chip">JS &amp; React output drills</span>
							<span class="chip">Blind 75 &amp; NeetCode 150</span>
							<span class="chip">80/20 Python, Postgres &amp; Systems</span>
						</div>
						<span class="card-cta">{iqDone > 0 ? 'Continue drilling →' : 'Open interview practice →'}</span>
					</div>
				</a>

				<a class="card tone-lime" href="/ai-product-engineer.html">
					<div class="card-top">
						<span class="card-tag">Career Roadmap · 6 Weeks</span>
						<span class="card-stat">{aiDone} / {AI_TOTAL_ACTIVE} days · {aiPct}%</span>
					</div>
					<h3>AI Product Engineer Roadmap</h3>
					<p>
						42-day shipping and startup job-search plan: build DevPulse with FastAPI and Claude/OpenAI
						APIs, ship the frontend, and convert live proof of work into interviews.
					</p>
					<progress
						class="os-progress"
						value={aiDone}
						max={AI_TOTAL_ACTIVE}
						aria-label="AI Product Engineer roadmap progress"
					></progress>
					<div class="card-meta">
						<span class="chip">30 active build days</span>
						<span class="chip">DevPulse AI</span>
						<span class="chip">Per-day notes</span>
					</div>
					<div class="card-cta">{aiDone > 0 ? 'Resume roadmap →' : 'Open roadmap →'}</div>
				</a>

				<a class="card tone-cyan" href="/auth.html">
					<div class="card-top">
						<span class="card-tag">Security Checklist · 3 Sections</span>
						<span class="card-stat">{authDone} / {AUTH_TOTAL} tasks · {authPct}%</span>
					</div>
					<h3>Auth Mastery Checklist</h3>
					<p>
						Master authentication from first principles: HS256/RS256 JWTs, Argon2 &amp; bcrypt hashing,
						refresh token rotation, httpOnly cookies, CSRF/XSS, and production failure modes.
					</p>
					<progress
						class="os-progress"
						value={authDone}
						max={AUTH_TOTAL}
						aria-label="Auth Mastery checklist progress"
					></progress>
					<div class="card-meta">
						<span class="chip">JWT + rotation</span>
						<span class="chip">httpOnly + CSRF</span>
						<span class="chip">Notes + FSRS</span>
					</div>
					<div class="card-cta">{authDone > 0 ? 'Resume checklist →' : 'Open checklist →'}</div>
				</a>

				<a class="card tone-orange" href="/backend.html">
					<div class="card-top">
						<span class="card-tag">Backend Roadmap · 10 Weeks</span>
						<span class="card-stat">{backendDone} / {BACKEND_TOTAL} tasks · {backendPct}%</span>
					</div>
					<h3>Backend Stack Mastery</h3>
					<p>
						Interview-ready FastAPI production patterns, PostgreSQL SQL fluency, EXPLAIN ANALYZE
						indexing, SQLAlchemy 2.0, Alembic migrations, Docker, and full-stack integration.
					</p>
					<progress
						class="os-progress"
						value={backendDone}
						max={BACKEND_TOTAL}
						aria-label="Backend Stack roadmap progress"
					></progress>
					<div class="card-meta">
						<span class="chip">FastAPI + Pydantic v2</span>
						<span class="chip">Postgres + EXPLAIN</span>
						<span class="chip">Notes + FSRS</span>
					</div>
					<div class="card-cta">{backendDone > 0 ? 'Continue backend →' : 'Open backend plan →'}</div>
				</a>

				<a class="card tone-rose" href="/workout.html" data-sveltekit-reload>
					<div class="card-top">
						<span class="card-tag">Training · Week {String(workoutWeek).padStart(2, '0')}</span>
						<span class="card-stat">{workoutDone} / {WORKOUT_TOTAL} sets · {workoutPct}%</span>
					</div>
					<h3>Workout Program</h3>
					<p>
						Seven-day body recomposition training log with chest, back, shoulders, and legs splits,
						exercise stopwatches, rest countdown timers, RIR progression rules, and 12-week history.
					</p>
					<progress
						class="os-progress"
						value={workoutDone}
						max={WORKOUT_TOTAL}
						aria-label="Workout program weekly progress"
					></progress>
					<div class="card-meta">
						<span class="chip">7-day split</span>
						<span class="chip">Stopwatches + rest timer</span>
						<span class="chip">2 RIR log</span>
					</div>
					<div class="card-cta">{workoutDone > 0 ? 'Log today’s session →' : 'Open workout tracker →'}</div>
				</a>
			</section>

			<section class="section-copy">
				<h2 id="tech-coverage">Technologies and Interview Topics Covered</h2>
				<p>
					Each tracker targets practical, interview-ready mastery across frontend, backend,
					authentication security, applied AI engineering, and strength training.
				</p>
				<div class="topic-grid">
					<article class="topic-box">
						<h3>JavaScript &amp; React Frontend</h3>
						<p>
							Closures, prototypes, event loop microtasks, Promise combinators, debounce/throttle
							polyfills, React hooks, stale closures, reconciliation keys, and timed machine coding
							UI challenges.
						</p>
					</article>
					<article class="topic-box">
						<h3>Python, FastAPI &amp; PostgreSQL</h3>
						<p>
							Async FastAPI dependency injection, Pydantic v2, SQLAlchemy 2.0, Alembic migrations,
							SQL joins and window functions, B-tree indexing, EXPLAIN ANALYZE, and cursor
							pagination.
						</p>
					</article>
					<article class="topic-box">
						<h3>Authentication &amp; Applied AI</h3>
						<p>
							Stateless vs stateful auth, JWT HS256/RS256 signing, refresh token revocation, RAG
							retrieval and reranking, LLM tool calling, evaluations, and startup product shipping.
						</p>
					</article>
				</div>
			</section>

			<section class="section-copy">
				<h2>Frequently Asked Questions</h2>
				<div class="faq-list">
					<details class="faq-item">
						<summary>How is progress, notes, and spaced repetition saved across these trackers?</summary>
						<p>
							Completion checkmarks and timers stay in <code>localStorage</code>, while personal
							Markdown notes, FSRS spaced-repetition card states, and review logs are stored locally
							in IndexedDB via Dexie.js—with full JSON/Markdown/Anki exports and optional private
							Cloudflare D1 sync.
						</p>
					</details>
					<details class="faq-item">
						<summary>Which technologies and interview rounds are covered in the hub?</summary>
						<p>
							The trackers cover JavaScript theory and output quizzes, React hooks and
							reconciliation, frontend machine coding, MeetaPro FG300, Blind 75 and NeetCode 150
							DSA, Python and FastAPI, PostgreSQL indexing and EXPLAIN ANALYZE, JWT and
							refresh-token authentication, Applied AI/RAG, and distributed system design.
						</p>
					</details>
					<details class="faq-item">
						<summary>In what order should I follow the backend, auth, and AI product engineer roadmaps?</summary>
						<p>
							Start with the <a href="/auth.html">Auth Mastery Checklist</a> alongside Week 1 of
							<a href="/backend.html">Backend Stack Mastery</a> to master JWTs, hashing, and FastAPI
							patterns, then execute the 6-week
							<a href="/ai-product-engineer.html">AI Product Engineer Roadmap</a> to ship DevPulse
							while running daily drills in
							<a href="/interview-questions.html">Interview Questions</a>.
						</p>
					</details>
				</div>
			</section>
		</main>

		<footer class="site-footer">
			<span>os.pawel.in · Standalone engineering &amp; training trackers</span>
			<nav class="footer-links" aria-label="Footer">
				<a href="/interview-questions.html">Interview Questions</a>
				<a href="/ai-product-engineer.html">AI Engineer</a>
				<a href="/backend.html">Backend Stack</a>
				<a href="/auth.html">Auth Mastery</a>
				<a href="/workout.html" data-sveltekit-reload>Workout</a>
			</nav>
		</footer>
	</div>
</div>

<ReviewDialog
	open={reviewOpen}
	onClose={() => (reviewOpen = false)}
	starterCandidates={ALL_STARTER_CANDIDATES}
	initialTab={reviewTab}
/>
<BackupSyncDialog open={syncOpen} onClose={() => (syncOpen = false)} onRestored={readHubTelemetry} />

<style>
	:global(body) {
		margin: 0;
	}

	.hub-page {
		--bg: #0c0d10;
		--surface: #15171c;
		--surface-strong: #1b1e25;
		--border: rgba(255, 255, 255, 0.085);
		--text: #f4f3ef;
		--muted: #9b9fa8;
		--lime: #7ba7f7;
		--cyan: #e5b84b;
		--orange: #7ba7f7;
		--rose: #ff7847;
		--emerald: #5fd1a5;
		--coral: #f0714d;
		--os-pill-accent-color: #dbeafe;
		--os-pill-accent-bg: rgba(123, 167, 247, 0.12);
		--os-pill-accent-border: rgba(123, 167, 247, 0.36);
		--os-pill-accent-hover-bg: rgba(123, 167, 247, 0.2);
		--os-pill-accent-hover-border: rgba(123, 167, 247, 0.6);
		--os-pill-badge-bg: rgba(123, 167, 247, 0.24);
		position: relative;
		isolation: isolate;
		min-height: 100vh;
		min-height: 100dvh;
		font-family: var(--os-font-sans);
		line-height: 1.5;
		color: var(--text);
		color-scheme: dark;
		overflow-wrap: break-word;
		background: var(--bg);
	}

	.page-wallpaper {
		position: fixed;
		inset: 0;
		z-index: -1;
		pointer-events: none;
		background-color: #0c0d10;
		background-image:
			radial-gradient(ellipse 75% 45% at 50% -8%, rgba(255, 255, 255, 0.065), transparent 68%),
			linear-gradient(to right, rgba(255, 255, 255, 0.03) 1px, transparent 1px),
			linear-gradient(to bottom, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
		background-size: 100% 100%, 48px 48px, 48px 48px;
		-webkit-mask-image: radial-gradient(ellipse 90% 80% at 50% 30%, #000 35%, transparent 100%);
		mask-image: radial-gradient(ellipse 90% 80% at 50% 30%, #000 35%, transparent 100%);
	}

	.hub-page *,
	.hub-page *::before,
	.hub-page *::after {
		box-sizing: border-box;
	}

	a {
		color: inherit;
	}
	:where(a, code) {
		overflow-wrap: anywhere;
	}
	h1,
	h2,
	h3 {
		text-wrap: balance;
	}
	p {
		text-wrap: pretty;
	}

	:where(a, button):focus-visible {
		outline: 2px solid var(--lime);
		outline-offset: 3px;
	}

	.skip-link {
		position: absolute;
		left: 1rem;
		top: -4rem;
		z-index: 20;
		padding: 0.625rem 1rem;
		border-radius: 999px;
		background: var(--lime);
		color: #0e0f14;
		font-size: 0.78rem;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		text-decoration: none;
	}
	.skip-link:focus {
		top: 1rem;
	}

	.shell {
		width: min(1120px, calc(100% - 2rem));
		margin-inline: auto;
		padding-block: 2.25rem max(3.5rem, env(safe-area-inset-bottom, 0px));
	}

	.top-nav {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 1.25rem;
	}

	.nav-pill {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.25rem;
		padding: 0.45rem 0.9rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: #14161b;
		color: var(--muted);
		font-size: 0.82rem;
		letter-spacing: 0.04em;
		text-decoration: none;
		transition:
			border-color 0.15s ease,
			color 0.15s ease,
			background 0.15s ease;
	}

	.nav-pill:hover,
	.nav-pill[aria-current='page'] {
		color: var(--text);
		border-color: rgba(123, 167, 247, 0.45);
		background: #1b202b;
	}

	.hero {
		position: relative;
		overflow: hidden;
		padding: clamp(1.35rem, 3.2vw, 2rem);
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 26px;
		background: linear-gradient(180deg var(--in-oklab), #181a20 0%, #121419 100%);
		box-shadow:
			0 28px 60px -16px rgba(0, 0, 0, 0.7),
			inset 0 1px 0 rgba(255, 255, 255, 0.09);
	}

	.hero::after {
		content: '';
		position: absolute;
		inset: 0 0 auto 0;
		height: 1px;
		background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.22), transparent);
		pointer-events: none;
	}

	.hero-grid {
		display: grid;
		grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.95fr);
		gap: 1.5rem 2rem;
		align-items: center;
	}

	@media (max-width: 54em) {
		.hero-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.eyebrow {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.35rem 0.7rem;
		border-radius: 999px;
		border: 1px solid rgba(123, 167, 247, 0.28);
		background: rgba(123, 167, 247, 0.08);
		color: var(--lime);
		font-size: 0.74rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h1 {
		margin: 0.95rem 0 0.75rem;
		max-width: 22ch;
		font-family: var(--os-font-sans);
		font-size: clamp(2rem, 1.3rem + 3vw, 3.25rem);
		line-height: 1.03;
		font-weight: 700;
		letter-spacing: -0.03em;
	}

	.hero-sub {
		max-width: 56ch;
		margin: 0;
		color: var(--muted);
		font-size: 0.98rem;
		line-height: 1.68;
	}

	.hero-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.65rem;
		margin-top: 1.25rem;
	}

	.cta-primary {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		min-block-size: 2.65rem;
		padding: 0.6rem 1.15rem;
		border-radius: 999px;
		background: var(--text);
		color: #0c0d10;
		font-size: 0.88rem;
		font-weight: 600;
		text-decoration: none;
		transition:
			transform 0.15s ease,
			opacity 0.15s ease;
	}

	.cta-primary:hover {
		transform: translateY(-1px);
		opacity: 0.92;
	}

	.cta-secondary {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-block-size: 2.65rem;
		padding: 0.6rem 1.05rem;
		border-radius: 999px;
		border: 1px solid rgba(255, 255, 255, 0.14);
		background: rgba(255, 255, 255, 0.045);
		color: var(--text);
		font: inherit;
		font-size: 0.86rem;
		font-weight: 500;
		text-decoration: none;
		cursor: pointer;
		transition:
			border-color 0.15s ease,
			background 0.15s ease;
	}

	.cta-secondary:hover {
		border-color: rgba(123, 167, 247, 0.48);
		background: rgba(123, 167, 247, 0.12);
	}

	.telemetry-panel {
		display: grid;
		gap: 1rem;
		padding: 1.15rem;
		border-radius: 20px;
		background: #0f1116;
		border: 1px solid rgba(255, 255, 255, 0.09);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05);
	}

	.telemetry-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.telemetry-kicker {
		font-size: 0.72rem;
		font-weight: 600;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--muted);
	}

	.telemetry-sync-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-block-size: 1.9rem;
		padding: 0.2rem 0.65rem;
		border-radius: 999px;
		border: 1px solid rgba(255, 255, 255, 0.1);
		background: rgba(255, 255, 255, 0.04);
		color: var(--text);
		font: inherit;
		font-size: 0.74rem;
		cursor: pointer;
	}

	.telemetry-sync-pill:hover {
		border-color: rgba(255, 255, 255, 0.24);
	}

	.sync-indicator {
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 50%;
		background: var(--muted);
	}

	.sync-indicator.is-online {
		background: var(--emerald);
	}

	.telemetry-readiness {
		display: grid;
		gap: 0.5rem;
	}

	.readiness-row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.readiness-pct {
		font-size: 2.15rem;
		font-weight: 700;
		line-height: 1;
		letter-spacing: -0.03em;
		font-variant-numeric: tabular-nums;
	}

	.readiness-meta {
		font-size: 0.82rem;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}

	.readiness-meta strong {
		color: var(--text);
		font-weight: 600;
	}

	.telemetry-kpis {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.55rem;
	}

	@media (max-width: 28em) {
		.telemetry-kpis {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.kpi-tile {
		display: grid;
		gap: 0.15rem;
		padding: 0.65rem 0.75rem;
		border-radius: 14px;
		background: #161920;
		border: 1px solid rgba(255, 255, 255, 0.07);
	}

	.kpi-val {
		font-size: 1.2rem;
		font-weight: 700;
		line-height: 1.1;
		font-variant-numeric: tabular-nums;
		color: var(--text);
	}

	.kpi-lbl {
		font-size: 0.72rem;
		color: var(--muted);
	}

	.usp-strip {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.85rem;
		margin-top: 1.35rem;
		padding-top: 1.25rem;
		border-top: 1px solid rgba(255, 255, 255, 0.08);
	}

	@media (max-width: 48em) {
		.usp-strip {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.usp-item {
		display: flex;
		align-items: flex-start;
		gap: 0.7rem;
	}

	.usp-num {
		font-size: 0.72rem;
		font-weight: 700;
		color: var(--lime);
		letter-spacing: 0.08em;
		padding-top: 0.15rem;
		font-variant-numeric: tabular-nums;
	}

	.usp-title {
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--text);
		margin-bottom: 0.15rem;
	}

	.usp-copy {
		margin: 0;
		font-size: 0.8rem;
		line-height: 1.5;
		color: var(--muted);
	}

	/* Native <progress> styling per Modern Web Guidance */
	progress.os-progress {
		--progress-bar-radius: 999px;
		--progress-bar-track: rgba(255, 255, 255, 0.08);
		--progress-bar-fill: var(--card-accent, var(--lime));
		appearance: none;
		display: block;
		width: 100%;
		height: 6px;
		border: 0 solid;
		border-radius: var(--progress-bar-radius);
		background: var(--progress-bar-track);
		overflow: clip;
	}

	progress.os-progress--hero {
		height: 7px;
		--progress-bar-fill: linear-gradient(90deg var(--in-oklab), #7ba7f7, #5fd1a5);
	}

	progress.os-progress::-webkit-progress-bar {
		background: transparent;
	}

	progress.os-progress::-webkit-progress-value {
		background: var(--progress-bar-fill);
		border-radius: var(--progress-bar-radius);
		transition: inline-size 0.3s ease;
	}

	progress.os-progress::-moz-progress-bar {
		background: var(--progress-bar-fill);
		border-radius: var(--progress-bar-radius);
		transition: inline-size 0.3s ease;
	}

	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
		gap: 1.125rem;
		margin-top: 1.625rem;
	}

	.cards-header {
		grid-column: 1 / -1;
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
	}

	.cards-heading {
		margin: 0;
		font-size: 1.15rem;
		font-weight: 600;
		color: var(--text);
		letter-spacing: -0.01em;
	}

	.cards-sub {
		font-size: 0.84rem;
		color: var(--muted);
	}

	.card {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 0.8rem;
		min-height: 15rem;
		padding: 1.35rem;
		border-radius: 24px;
		border: 1px solid var(--border);
		text-decoration: none;
		background: var(--surface);
		transition:
			transform 0.2s ease,
			border-color 0.2s ease,
			background 0.2s ease;
		box-shadow:
			0 16px 36px -14px rgba(0, 0, 0, 0.55),
			inset 0 1px 0 rgba(255, 255, 255, 0.06);
		min-width: 0;
	}

	@media (min-width: 48em) {
		.card-featured {
			grid-column: 1 / -1;
			min-height: 0;
		}
	}

	.card:hover {
		transform: translateY(-4px);
		border-color: color-mix(in oklab, var(--card-accent, #ffffff) 42%, transparent);
		background: var(--surface-strong);
	}

	.card-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.card-stat {
		font-size: 0.78rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--card-accent, var(--muted));
	}

	.card-split {
		display: grid;
		grid-template-columns: minmax(0, 1.5fr) minmax(0, 0.85fr);
		gap: 1rem 1.5rem;
		align-items: end;
	}

	@media (max-width: 44em) {
		.card-split {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.card-main {
		display: grid;
		gap: 0.55rem;
	}

	.card-progress-wrap {
		display: grid;
		gap: 0.45rem;
		padding: 0.85rem 0.95rem;
		border-radius: 16px;
		background: rgba(12, 13, 16, 0.55);
		border: 1px solid rgba(255, 255, 255, 0.07);
	}

	.card-progress-labels {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: 0.78rem;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}

	.card-bottom {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem 1rem;
		margin-top: auto;
	}

	.card-tag {
		width: fit-content;
		max-width: 100%;
		padding: 0.32rem 0.62rem;
		border-radius: 999px;
		font-size: 0.72rem;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}

	.tone-emerald {
		--card-accent: var(--emerald);
	}
	.tone-lime {
		--card-accent: var(--coral);
	}
	.tone-cyan {
		--card-accent: var(--cyan);
	}
	.tone-orange {
		--card-accent: var(--orange);
	}
	.tone-rose {
		--card-accent: var(--rose);
	}

	.tone-emerald .card-tag {
		background: rgba(95, 209, 165, 0.1);
		border: 1px solid rgba(95, 209, 165, 0.26);
		color: var(--emerald);
	}
	.tone-lime .card-tag {
		background: rgba(240, 113, 77, 0.11);
		border: 1px solid rgba(240, 113, 77, 0.28);
		color: var(--coral);
	}
	.tone-cyan .card-tag {
		background: rgba(229, 184, 75, 0.1);
		border: 1px solid rgba(229, 184, 75, 0.28);
		color: var(--cyan);
	}
	.tone-orange .card-tag {
		background: rgba(123, 167, 247, 0.1);
		border: 1px solid rgba(123, 167, 247, 0.26);
		color: var(--orange);
	}
	.tone-rose .card-tag {
		background: rgba(255, 120, 71, 0.11);
		border: 1px solid rgba(255, 120, 71, 0.28);
		color: var(--rose);
	}

	.card h3 {
		margin: 0;
		font-size: clamp(1.2rem, 1.08rem + 0.5vw, 1.48rem);
		line-height: 1.18;
	}

	.card p {
		margin: 0;
		color: var(--muted);
		line-height: 1.62;
		font-size: 0.94rem;
	}

	.card-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
		margin-top: auto;
	}

	.card-featured .card-meta {
		margin-top: 0;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		padding: 0.35rem 0.6rem;
		border-radius: 10px;
		background: rgba(255, 255, 255, 0.04);
		border: 1px solid rgba(255, 255, 255, 0.08);
		color: var(--muted);
		font-size: 0.78rem;
	}

	.card-cta {
		margin-top: 0.25rem;
		color: var(--text);
		font-size: 0.84rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.card-featured .card-cta {
		margin-top: 0;
	}

	.section-copy {
		margin-top: 1.625rem;
		padding: clamp(1.25rem, 3vw, 1.5rem);
		border-radius: 24px;
		border: 1px solid var(--border);
		background: #14161b;
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
	}

	.section-copy h2 {
		margin: 0 0 0.75rem;
		font-size: 1.2rem;
	}

	.section-copy p {
		margin: 0;
		color: var(--muted);
		line-height: 1.75;
	}

	.topic-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 15.5rem), 1fr));
		gap: 0.875rem;
		margin-top: 1rem;
	}

	.topic-box {
		padding: 1rem;
		border-radius: 16px;
		border: 1px solid rgba(255, 255, 255, 0.08);
		background: rgba(255, 255, 255, 0.035);
	}

	.topic-box h3 {
		margin: 0 0 0.4rem;
		font-size: 1rem;
		color: var(--text);
	}

	.topic-box p {
		margin: 0;
		font-size: 0.9rem;
		line-height: 1.6;
		color: var(--muted);
	}

	.faq-list {
		display: grid;
		gap: 0.75rem;
		margin-top: 1rem;
	}

	.faq-item {
		border-radius: 16px;
		border: 1px solid rgba(255, 255, 255, 0.09);
		background: rgba(255, 255, 255, 0.035);
		overflow: hidden;
	}

	.faq-item summary {
		padding: 0.95rem 1.1rem;
		font-weight: 600;
		font-size: 0.96rem;
		color: var(--text);
		cursor: pointer;
		list-style: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.faq-item summary::-webkit-details-marker {
		display: none;
	}
	.faq-item summary::after {
		content: '+';
		color: var(--lime);
		font-size: 1.15rem;
		line-height: 1;
		flex-shrink: 0;
	}
	.faq-item[open] summary::after {
		content: '−';
	}
	.faq-item p {
		padding: 0 1.1rem 1rem;
		font-size: 0.92rem;
		line-height: 1.65;
	}

	.site-footer {
		margin-top: 1.75rem;
		padding: 1.25rem 0.25rem 0;
		border-top: 1px solid rgba(255, 255, 255, 0.12);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem 1.25rem;
		color: var(--muted);
		font-size: 0.84rem;
	}

	.footer-links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem 1rem;
	}

	.footer-links a {
		color: var(--muted);
		text-decoration: none;
	}

	.footer-links a:hover {
		color: var(--text);
	}

	@media (pointer: coarse) {
		.nav-pill,
		.card-cta,
		.faq-item summary,
		.footer-links a {
			min-block-size: 44px;
			display: inline-flex;
			align-items: center;
		}
		.faq-item summary {
			display: flex;
		}
	}

	@media (max-width: 35em) {
		.shell {
			width: calc(100% - 1.25rem);
			padding-block: 1.25rem max(2.25rem, env(safe-area-inset-bottom, 0px));
		}
		.hero {
			border-radius: 20px;
		}
		.cta-primary,
		.cta-secondary {
			width: 100%;
			justify-content: center;
		}
		.card {
			min-height: auto;
			padding: 1.125rem;
			border-radius: 20px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.card,
		.nav-pill,
		.cta-primary,
		.cta-secondary,
		progress.os-progress::-webkit-progress-value,
		progress.os-progress::-moz-progress-bar {
			transition: none;
		}
	}

	.daily-review-banner {
		margin-top: 1.5rem;
		padding: 1.15rem 1.35rem;
		border-radius: 20px;
		border: 1px solid rgba(123, 167, 247, 0.28);
		background: linear-gradient(135deg, rgba(123, 167, 247, 0.11), rgba(95, 209, 165, 0.06));
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem 1.5rem;
	}

	.daily-review-copy {
		display: grid;
		gap: 0.3rem;
		min-width: 0;
		flex: 1 1 20rem;
	}

	.daily-review-kicker {
		font-size: 0.72rem;
		font-weight: 600;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: #93c5fd;
	}

	.daily-review-copy h2 {
		margin: 0;
		font-size: clamp(1.08rem, 0.96rem + 0.5vw, 1.32rem);
		line-height: 1.25;
	}

	.daily-review-copy p {
		margin: 0;
		font-size: 0.88rem;
		color: var(--muted);
	}

	.daily-review-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.6rem;
	}
</style>
