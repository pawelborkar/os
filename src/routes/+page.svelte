<script lang="ts">
	import { onMount } from 'svelte';
	import BackupSyncDialog from '$lib/components/BackupSyncDialog.svelte';
	import ReviewDialog from '$lib/components/ReviewDialog.svelte';
	import { studyStore } from '$lib/stores/study.svelte';

	let reviewOpen = $state(false);
	let syncOpen = $state(false);

	onMount(() => {
		void studyStore.ensureLoaded();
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
							text: 'Every tracker saves progress locally in your browser (localStorage + IndexedDB via Dexie.js for Markdown notes and FSRS flashcard schedules), with full JSON/Markdown/Anki export and optional private GitHub Gist sync.'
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
	<meta name="theme-color" content="#10141f" />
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
	<link rel="preconnect" href="https://fonts.googleapis.com" />
	<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
	<link
		href="https://fonts.googleapis.com/css2?family=Outfit:wght@400..800&display=swap"
		rel="stylesheet"
	/>
	{@html jsonLd}
</svelte:head>

<div class="hub-page">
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
						onclick={() => (reviewOpen = true)}
					>
						FSRS Review <span class="os-badge-count">{studyStore.dueCount}</span>
					</button>
					<button type="button" class="os-pill-btn" onclick={() => (syncOpen = true)}>
						Backup / Gist Sync
					</button>
				</span>
			</nav>

			<div class="hero">
				<div class="eyebrow">Engineering &amp; Training Hub · os.pawel.in</div>
				<h1>Engineering roadmaps &amp; interview trackers, in one place.</h1>
				<p>
					A fast, static-prerendered Svelte 5 hub connecting study roadmaps, 773+ interview
					questions, personal Markdown notes in IndexedDB, FSRS spaced repetition, and private
					GitHub Gist sync.
				</p>
				<div class="hero-stats">
					<div class="hero-stat">5 interactive trackers</div>
					<div class="hero-stat">{studyStore.noteCount} personal notes saved</div>
					<div class="hero-stat">{studyStore.dueCount} FSRS flashcards due</div>
					<div class="hero-stat">Local-first IndexedDB + GitHub Gist sync</div>
				</div>
			</div>
		</header>

		<main id="main-content" tabindex="-1">
			<section class="cards">
				<h2 class="cards-heading">Interactive Trackers &amp; Roadmaps</h2>
				<a class="card card-featured tone-emerald" href="/interview-questions.html">
					<span class="card-tag">Interview Practice · Multi-Tech</span>
					<h3>JavaScript, React, Python, PostgreSQL &amp; Applied AI Interview Questions</h3>
					<p>
						Interactive coding and theory practice covering JavaScript closures, promises, and
						event-loop output drills, React hooks and reconciliation, frontend machine coding
						rounds, MeetaPro FG300, Blind 75 &amp; NeetCode 150 DSA, Python &amp; FastAPI,
						PostgreSQL indexing, RAG pipelines, and system design — with per-question Markdown notes
						and FSRS flashcards.
					</p>
					<div class="card-meta">
						<span class="chip">JS &amp; React theory + output drills</span>
						<span class="chip">Machine coding &amp; Blind 75 / NC150</span>
						<span class="chip">80/20 Python, Postgres, RAG &amp; Systems</span>
					</div>
					<div class="card-cta">Open interview practice →</div>
				</a>

				<a class="card tone-lime" href="/ai-product-engineer.html">
					<span class="card-tag">Career Roadmap</span>
					<h3>AI Product Engineer Roadmap</h3>
					<p>
						A six-week startup job-search and shipping plan that moves from FastAPI and
						Claude/OpenAI API foundations to deploying DevPulse, founder outreach, and interview prep.
					</p>
					<div class="card-meta">
						<span class="chip">42-day roadmap</span>
						<span class="chip">DevPulse AI project</span>
						<span class="chip">Per-day Markdown notes</span>
					</div>
					<div class="card-cta">Open roadmap →</div>
				</a>

				<a class="card tone-cyan" href="/auth.html">
					<span class="card-tag">Security Checklist</span>
					<h3>Auth Mastery Checklist</h3>
					<p>
						Authentication study guide covering JWT internals, bcrypt and Argon2 password hashing,
						refresh token rotation, httpOnly cookies, CSRF/XSS defenses, and production failure
						modes.
					</p>
					<div class="card-meta">
						<span class="chip">JWT + refresh rotation</span>
						<span class="chip">httpOnly cookies + CSRF</span>
						<span class="chip">Notes + FSRS cards</span>
					</div>
					<div class="card-cta">Open checklist →</div>
				</a>

				<a class="card tone-orange" href="/backend.html">
					<span class="card-tag">Backend Roadmap</span>
					<h3>Backend Stack Mastery</h3>
					<p>
						Ten-week backend interview roadmap focused on FastAPI production patterns, PostgreSQL
						SQL fluency, EXPLAIN ANALYZE indexing, SQLAlchemy 2.0, Alembic, Docker, and Next.js
						integration.
					</p>
					<div class="card-meta">
						<span class="chip">10-week curriculum</span>
						<span class="chip">FastAPI + PostgreSQL</span>
						<span class="chip">Notes + FSRS cards</span>
					</div>
					<div class="card-cta">Open backend plan →</div>
				</a>

				<a class="card tone-rose" href="/workout.html" data-sveltekit-reload>
					<span class="card-tag">Training Tracker</span>
					<h3>Workout Program</h3>
					<p>
						Seven-day body recomposition training log with chest, back, shoulders, and legs splits,
						built-in exercise stopwatches, rest countdown timers, RIR progression rules, and weekly
						history.
					</p>
					<div class="card-meta">
						<span class="chip">7-day strength split</span>
						<span class="chip">Exercise &amp; rest timers</span>
						<span class="chip">2 RIR recomposition log</span>
					</div>
					<div class="card-cta">Open workout tracker →</div>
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
							GitHub Gist sync.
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

<ReviewDialog open={reviewOpen} onClose={() => (reviewOpen = false)} />
<BackupSyncDialog open={syncOpen} onClose={() => (syncOpen = false)} />

<style>
	:global(body) {
		margin: 0;
	}

	.hub-page {
		--bg: #0e0f14;
		--surface: rgba(127, 108, 84, 0.3);
		--surface-strong: rgba(30, 35, 46, 0.84);
		--border: rgba(255, 255, 255, 0.14);
		--text: #f8f4ee;
		--muted: rgba(248, 244, 238, 0.72);
		--lime: #7fd7f8;
		--cyan: #9ba8ff;
		--orange: #ffbe6f;
		--rose: #d28cff;
		--emerald: #6ee7b7;
		min-height: 100vh;
		min-height: 100dvh;
		font-family: 'Outfit', sans-serif;
		line-height: 1.5;
		color: var(--text);
		overflow-wrap: break-word;
		background:
			radial-gradient(circle at 18% 18%, rgba(255, 216, 155, 0.36), transparent 22%),
			radial-gradient(circle at 82% 16%, rgba(238, 120, 78, 0.26), transparent 18%),
			radial-gradient(circle at 50% 78%, rgba(100, 129, 188, 0.24), transparent 24%),
			linear-gradient(180deg, #8f9ca3 0%, #52564f 32%, #1a2024 100%);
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
		background: rgba(24, 28, 38, 0.66);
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
		border-color: rgba(127, 215, 248, 0.45);
		background: rgba(30, 35, 46, 0.88);
	}

	.hero {
		position: relative;
		overflow: hidden;
		padding: clamp(1.25rem, 3.5vw, 2rem);
		border: 1px solid var(--border);
		border-radius: 28px;
		background: linear-gradient(180deg, rgba(118, 100, 80, 0.46), rgba(46, 43, 45, 0.44));
		box-shadow:
			0 30px 80px rgba(0, 0, 0, 0.34),
			inset 0 1px 0 rgba(255, 255, 255, 0.18);
		backdrop-filter: blur(26px) saturate(130%);
		-webkit-backdrop-filter: blur(26px) saturate(130%);
	}

	.hero::after {
		content: '';
		position: absolute;
		inset: auto -10% -40% auto;
		width: 320px;
		height: 320px;
		border-radius: 50%;
		background: radial-gradient(circle, rgba(200, 241, 53, 0.28), transparent 66%);
		pointer-events: none;
	}

	.eyebrow {
		display: inline-flex;
		align-items: center;
		gap: 0.625rem;
		padding: 0.45rem 0.75rem;
		border-radius: 999px;
		border: 1px solid rgba(127, 215, 248, 0.28);
		background: rgba(24, 28, 38, 0.66);
		color: var(--lime);
		font-size: 0.78rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h1 {
		margin: 1.125rem 0 0.875rem;
		max-width: 740px;
		font-family: 'Outfit', sans-serif;
		font-size: clamp(2.1rem, 1.3rem + 4vw, 4.4rem);
		line-height: 0.98;
		font-weight: 700;
		letter-spacing: -0.03em;
	}

	.hero p {
		max-width: 760px;
		margin: 0;
		color: var(--muted);
		font-size: 1.02rem;
		line-height: 1.75;
	}

	.hero-stats {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 1.375rem;
	}

	.hero-stat {
		padding: 0.625rem 0.875rem;
		border-radius: 16px;
		background: rgba(24, 28, 38, 0.58);
		border: 1px solid rgba(255, 255, 255, 0.12);
		color: var(--muted);
		font-size: 0.88rem;
	}

	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
		gap: 1.125rem;
		margin-top: 1.625rem;
	}

	.card {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 0.875rem;
		min-height: 14.5rem;
		padding: 1.375rem;
		border-radius: 24px;
		border: 1px solid var(--border);
		text-decoration: none;
		background: var(--surface);
		backdrop-filter: blur(20px);
		-webkit-backdrop-filter: blur(20px);
		transition:
			transform 0.2s ease,
			border-color 0.2s ease,
			background 0.2s ease;
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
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
		border-color: rgba(255, 255, 255, 0.24);
		background: var(--surface-strong);
	}

	.card-tag {
		width: fit-content;
		max-width: 100%;
		padding: 0.375rem 0.625rem;
		border-radius: 999px;
		font-size: 0.74rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	.tone-emerald .card-tag {
		background: rgba(110, 231, 183, 0.12);
		color: var(--emerald);
	}
	.tone-lime .card-tag {
		background: rgba(127, 215, 248, 0.12);
		color: var(--lime);
	}
	.tone-cyan .card-tag {
		background: rgba(155, 168, 255, 0.12);
		color: var(--cyan);
	}
	.tone-orange .card-tag {
		background: rgba(255, 190, 111, 0.12);
		color: var(--orange);
	}
	.tone-rose .card-tag {
		background: rgba(210, 140, 255, 0.12);
		color: var(--rose);
	}

	.card h3 {
		margin: 0;
		font-size: clamp(1.25rem, 1.1rem + 0.6vw, 1.55rem);
		line-height: 1.18;
	}

	.cards-heading {
		grid-column: 1 / -1;
		margin: 0;
		font-size: 1.15rem;
		font-weight: 600;
		color: var(--text);
		letter-spacing: -0.01em;
	}

	.card p {
		margin: 0;
		color: var(--muted);
		line-height: 1.68;
		font-size: 0.98rem;
	}

	.card-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: auto;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		padding: 0.4rem 0.65rem;
		border-radius: 12px;
		background: rgba(24, 28, 38, 0.58);
		border: 1px solid rgba(255, 255, 255, 0.12);
		color: var(--muted);
		font-size: 0.82rem;
	}

	.card-cta {
		margin-top: 0.35rem;
		color: var(--text);
		font-size: 0.92rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.section-copy {
		margin-top: 1.625rem;
		padding: clamp(1.25rem, 3vw, 1.5rem);
		border-radius: 24px;
		border: 1px solid var(--border);
		background: rgba(24, 28, 38, 0.62);
		backdrop-filter: blur(20px);
		-webkit-backdrop-filter: blur(20px);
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
		border: 1px solid rgba(255, 255, 255, 0.1);
		background: rgba(14, 15, 20, 0.45);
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
		border: 1px solid rgba(255, 255, 255, 0.12);
		background: rgba(14, 15, 20, 0.45);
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
		.hero-stat {
			width: 100%;
		}
		.card {
			min-height: auto;
			padding: 1.125rem;
			border-radius: 20px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.card,
		.nav-pill {
			transition: none;
		}
	}
</style>
