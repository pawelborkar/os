<script lang="ts">
	import { onMount } from 'svelte';
	import BackupSyncDialog from '$lib/components/BackupSyncDialog.svelte';
	import EnrollButton from '$lib/components/EnrollButton.svelte';
	import NoteEditor from '$lib/components/NoteEditor.svelte';
	import ReviewDialog from '$lib/components/ReviewDialog.svelte';
	import rawAi from '$lib/data/aiRoadmap.json';
	import type { AiDayEntry } from '$lib/data/types';
	import { AI_STARTER_CANDIDATES, makeAiCardSeed } from '$lib/srs/packs';
	import { studyStore } from '$lib/stores/study.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';

	const PHASE_SUMMARIES = rawAi.PHASE_SUMMARIES as Record<string, string>;
	const DAYS = rawAi.DAYS as AiDayEntry[];

	type DayStatus = 'todo' | 'inprog' | 'done' | 'skip';
	interface DayState {
		checked: boolean;
		status: DayStatus;
	}

	let stateMap = $state<Record<number, DayState>>({});
	let openNotes = $state<Record<number, boolean>>({});
	let reviewOpen = $state(false);
	let reviewFocusKey = $state<string | null>(null);
	let syncOpen = $state(false);

	function openReview(cardKey: string | null = null) {
		reviewFocusKey = cardKey;
		reviewOpen = true;
	}

	function loadLocal() {
		try {
			stateMap = JSON.parse(localStorage.getItem('roadmap-state') || '{}');
		} catch {
			stateMap = {};
		}
	}

	function saveLocal() {
		try {
			localStorage.setItem('roadmap-state', JSON.stringify(stateMap));
			syncStore.markChecklistChanged('roadmap-state');
		} catch {
			// Ignore
		}
	}

	onMount(() => {
		loadLocal();
		void studyStore.ensureLoaded();
		const onSyncRestored = () => loadLocal();
		window.addEventListener('os:sync-restored', onSyncRestored);
		return () => window.removeEventListener('os:sync-restored', onSyncRestored);
	});

	interface PhaseGroup {
		phase: number;
		title: string;
		goal: string;
		summary: string;
		entries: AiDayEntry[];
	}

	const phases: PhaseGroup[] = [];
	let cur: PhaseGroup | null = null;
	for (const entry of DAYS) {
		if (entry.phase) {
			cur = {
				phase: entry.phase,
				title: entry.phaseTitle || '',
				goal: entry.phaseGoal || '',
				summary: PHASE_SUMMARIES[String(entry.phase)] || '',
				entries: []
			};
			phases.push(cur);
		}
		if (cur) cur.entries.push(entry);
	}

	const activeDays = DAYS.filter((d) => d.id && !d.off);
	const doneCount = $derived(
		activeDays.filter((d) => d.id && stateMap[d.id]?.status === 'done').length
	);
	const inprogCount = $derived(
		activeDays.filter((d) => d.id && stateMap[d.id]?.status === 'inprog').length
	);
	const pct = $derived(activeDays.length ? Math.round((doneCount / activeDays.length) * 100) : 0);

	function toggleCheck(id: number) {
		const prev = stateMap[id] ?? { checked: false, status: 'todo' as DayStatus };
		const nextChecked = !prev.checked;
		const nextStatus: DayStatus = nextChecked
			? 'done'
			: prev.status === 'done'
				? 'todo'
				: prev.status;
		stateMap = { ...stateMap, [id]: { checked: nextChecked, status: nextStatus } };
		saveLocal();
	}

	function changeStatus(id: number, status: DayStatus) {
		stateMap = { ...stateMap, [id]: { status, checked: status === 'done' } };
		saveLocal();
	}

	function toggleNote(id: number) {
		openNotes = { ...openNotes, [id]: !openNotes[id] };
	}

	const TAG_MAP: Record<string, string> = {
		build: 'tag-build',
		learn: 'tag-learn',
		ship: 'tag-ship',
		apply: 'tag-apply',
		off: 'tag-off',
		prep: 'tag-prep'
	};
	const TAG_LABELS: Record<string, string> = {
		build: 'BUILD',
		learn: 'LEARN',
		ship: 'SHIP',
		apply: 'APPLY',
		off: 'OFF',
		prep: 'PREP'
	};

	const starterCandidates = AI_STARTER_CANDIDATES;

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
				'@id': 'https://os.pawel.in/ai-product-engineer.html#primaryimage',
				url: 'https://os.pawel.in/assets/og/og-ai-product-engineer.png',
				width: 1200,
				height: 630,
				caption: 'AI Product Engineer Roadmap'
			},
			{
				'@type': 'BreadcrumbList',
				'@id': 'https://os.pawel.in/ai-product-engineer.html#breadcrumb',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: 'Hub', item: 'https://os.pawel.in/' },
					{
						'@type': 'ListItem',
						position: 2,
						name: 'AI Product Engineer Roadmap',
						item: 'https://os.pawel.in/ai-product-engineer.html'
					}
				]
			},
			{
				'@type': 'WebPage',
				'@id': 'https://os.pawel.in/ai-product-engineer.html#webpage',
				url: 'https://os.pawel.in/ai-product-engineer.html',
				name: 'AI Product Engineer Roadmap | 6-Week FastAPI & LLM Plan',
				description:
					'Six-week roadmap for closing skill gaps, shipping DevPulse with FastAPI and LLMs, applying to startup roles, and preparing for interviews.',
				isPartOf: { '@id': 'https://os.pawel.in/#website' },
				primaryImageOfPage: {
					'@id': 'https://os.pawel.in/ai-product-engineer.html#primaryimage'
				},
				breadcrumb: { '@id': 'https://os.pawel.in/ai-product-engineer.html#breadcrumb' },
				datePublished: '2026-11-25',
				dateModified: '2026-11-30',
				inLanguage: 'en'
			}
		]
	})}<\/script>`;
</script>

<svelte:head>
	<title>AI Product Engineer Roadmap | 6-Week FastAPI &amp; LLM Plan</title>
	<meta
		name="description"
		content="Six-week AI product engineer roadmap: master FastAPI, GitHub REST API, Claude &amp; OpenAI LLMs, deploy DevPulse on Vercel/Railway, and prep startup interviews."
	/>
	<meta name="author" content="Pawel" />
	<meta
		name="robots"
		content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"
	/>
	<meta name="theme-color" content="#0c0d10" />
	<link rel="canonical" href="https://os.pawel.in/ai-product-engineer.html" />
	<meta property="og:type" content="website" />
	<meta property="og:locale" content="en_US" />
	<meta property="og:site_name" content="Pawel's Trackers Hub" />
	<meta property="og:url" content="https://os.pawel.in/ai-product-engineer.html" />
	<meta property="og:title" content="AI Product Engineer Roadmap | 6-Week FastAPI &amp; LLM Plan" />
	<meta
		property="og:description"
		content="A six-week roadmap for becoming job-ready through product shipping with FastAPI, LLMs, React/SvelteKit, founder outreach, and interview preparation."
	/>
	<meta property="og:image" content="https://os.pawel.in/assets/og/og-ai-product-engineer.png" />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="AI Product Engineer Roadmap | 6-Week FastAPI &amp; LLM Plan" />
	<meta name="twitter:image" content="https://os.pawel.in/assets/og/og-ai-product-engineer.png" />
	{@html jsonLd}
</svelte:head>

<div class="ai-page">
	<a class="skip-link" href="#main-content">Skip to main content</a>
	<div class="bg-ambient" aria-hidden="true">
		<div class="bg-orb orb-lime"></div>
		<div class="bg-orb orb-cyan"></div>
		<div class="bg-orb orb-purple"></div>
	</div>

	<div class="page-shell">
		<header class="mb-8">
			<nav class="top-links" aria-label="Primary">
				<a class="top-link" href="/">All Trackers</a>
				<a class="top-link" href="/interview-questions.html">Interview Questions</a>
				<a class="top-link" href="/ai-product-engineer.html" aria-current="page"
					>AI Engineer Roadmap</a
				>
				<a class="top-link" href="/backend.html">Backend Stack</a>
				<a class="top-link" href="/auth.html">Auth Mastery</a>
				<a class="top-link" href="/workout.html" data-sveltekit-reload>Workout</a>
				<span class="os-tool-bar" style="margin-left:auto;">
					<button
						type="button"
						class="os-pill-btn os-pill-btn--accent"
						onclick={() => openReview()}
						title="Open Daily Review flashcards (powered by FSRS)"
					>
						Daily Review <span class="os-badge-count">{studyStore.dueCount}</span>
					</button>
					<button type="button" class="os-pill-btn" onclick={() => (syncOpen = true)}>
						Backup / Sync
					</button>
				</span>
			</nav>

			<p class="eyebrow">// AI Product Engineer Roadmap · 2026</p>
			<h1 class="hero-title">
				AI Product Engineer:<br />From indie dev to <span class="hero-highlight">hired.</span>
			</h1>
			<p class="hero-desc">
				This six-week AI product engineer roadmap turns a scattered startup job search into a
				structured execution plan: establish credibility, build and deploy DevPulse with FastAPI and
				Claude/OpenAI APIs, ship a React or SvelteKit frontend, and convert live proof of work into
				startup interviews.
			</p>
			<div class="meta-pills">
				<span class="glass-pill">2–3 hrs/day</span>
				<span class="glass-pill">Off: Mon &amp; Thu</span>
				<span class="glass-pill">6 weeks · 42 days</span>
				<span class="glass-pill">&lt;50 person product startup</span>
			</div>
		</header>

		<main id="main-content" tabindex="-1">
			<div class="stats-grid">
				<div class="stat-card">
					<div class="stat-num" style="color:var(--ai-sage);">{doneCount}</div>
					<div class="stat-lbl">Days done</div>
				</div>
				<div class="stat-card">
					<div class="stat-num" style="color:var(--ai-text);">42</div>
					<div class="stat-lbl">Total days</div>
				</div>
				<div class="stat-card">
					<div class="stat-num" style="color:var(--ai-cerulean);">{inprogCount}</div>
					<div class="stat-lbl">In progress</div>
				</div>
				<div class="stat-card">
					<div class="stat-num" style="color:var(--ai-coral);">{pct}%</div>
					<div class="stat-lbl">Complete</div>
				</div>
			</div>

			<div class="prog-wrap">
				<div class="prog-head">
					<span>Overall progress</span>
					<span style="color:var(--ai-coral);">{doneCount} / {activeDays.length} active days</span>
				</div>
				<div class="progress-track">
					<div class="progress-fill" style="width:{pct}%"></div>
				</div>
			</div>

			<section class="intro-card">
				<div class="intro-row">
					<span class="tag tag-learn">Roadmap Guide</span>
					<h2 class="intro-h2">Tech stack &amp; phase overview for startup product engineering</h2>
				</div>
				<p class="intro-p">
					Each phase connects practical engineering execution with hiring outcomes: FastAPI routing,
					Pydantic models, OAuth2, GitHub REST API ingestion, LLM prompt summarization, React or
					SvelteKit UI delivery, Railway/Render/Vercel deployment, DSA patterns, system design, and
					direct founder outreach.
				</p>
				<div class="seo-topics">
					<span class="seo-pill">FastAPI &amp; Pydantic</span>
					<span class="seo-pill">Claude &amp; OpenAI APIs</span>
					<span class="seo-pill">GitHub REST API &amp; httpx</span>
					<span class="seo-pill">React &amp; SvelteKit</span>
					<span class="seo-pill">Railway, Render &amp; Vercel</span>
					<span class="seo-pill">pytest &amp; Rate Limiting</span>
					<span class="seo-pill">DSA &amp; System Design</span>
				</div>
			</section>

			<nav class="phase-nav" aria-label="Jump to roadmap phases">
				{#each phases as phase}
					{@const pDays = phase.entries.filter((e) => e.id && !e.off)}
					{@const pDone = pDays.filter((e) => e.id && stateMap[e.id]?.status === 'done').length}
					<a class="phase-link" href={`#phase-${phase.phase}`}>
						<span class="phase-link-kicker">Phase 0{phase.phase}</span>
						<span class="phase-link-title">{phase.title}</span>
						<span class="phase-link-meta"
							>{phase.summary} {pDone}/{pDays.length} active days complete.</span
						>
					</a>
				{/each}
			</nav>

			<section class="project-card">
				<div class="intro-row" style="margin-bottom:1rem;">
					<span class="tag tag-build">The Project</span>
					<h2 class="intro-h2">DevPulse — AI-powered Developer Activity Summarizer</h2>
				</div>
				<div class="proj-grid">
					<div>
						<h3 class="proj-h3">What you'll build</h3>
						<ul class="proj-ul">
							<li>→ FastAPI backend with GitHub OAuth &amp; REST API ingestion</li>
							<li>→ Fetches commits, pull requests, and repository activity</li>
							<li>→ Summarizes activity via Anthropic Claude / OpenAI APIs</li>
							<li>→ Weekly "what did I build" AI engineering digest</li>
							<li>→ React or SvelteKit responsive web frontend</li>
							<li>→ Deployed live on Railway, Render, and Vercel</li>
						</ul>
					</div>
					<div>
						<h3 class="proj-h3">Why this project</h3>
						<ul class="proj-ul">
							<li>→ Proves FastAPI &amp; Python backend engineering from scratch</li>
							<li>→ Demonstrates production LLM integration, caching &amp; rate limiting</li>
							<li>→ Genuinely useful developer productivity workflow</li>
							<li>→ Directly relevant to AI and devtools startups</li>
							<li>→ Scoped to build and ship cleanly in two weeks</li>
							<li>→ Live production URL that hiring founders can verify</li>
						</ul>
					</div>
				</div>
			</section>

			<div>
				{#each phases as phase}
					<section class="phase-section" id={`phase-${phase.phase}`}>
						<div class="phase-header">
							<span class="phase-badge">Phase 0{phase.phase}</span>
							<h2 class="phase-h2">{phase.title}</h2>
							<span class="phase-goal">{phase.goal}</span>
						</div>
						<p class="phase-summary">{phase.summary}</p>

						{#each phase.entries as day}
							{#if day.milestone}
								<div class="milestone-row">
									<span class="tag tag-milestone">✦ milestone</span>
									<span class="milestone-txt">{day.milestone}</span>
								</div>
							{:else if day.id}
								{@const st = stateMap[day.id] ?? {
									checked: false,
									status: day.off ? 'skip' : 'todo'
								}}
								{@const isDone = st.status === 'done' || st.checked}
								{@const isOff = Boolean(day.off)}
								{@const noteKey = `page:ai:${day.id}`}
								{@const hasN = studyStore.hasNote(noteKey)}
								{@const noteOpen = Boolean(openNotes[day.id])}
								<div
									class="glass-row"
									class:off-row={isOff}
									class:done={isDone && !isOff}
									id={`row-${day.id}`}
								>
									<div class="row-top">
										<div class="day-col">
											{#if !isOff}
												<button
													type="button"
													class="custom-check"
													class:checked={isDone}
													aria-pressed={isDone}
													aria-label={`Mark ${day.num} ${day.task} complete`}
													onclick={() => day.id && toggleCheck(day.id)}
												></button>
											{:else}
												<div style="width:22px;flex-shrink:0;"></div>
											{/if}
											<div>
												<div class="day-name" style="opacity:{isOff ? 0.45 : 0.92}">{day.name}</div>
												<div class="day-num">{day.num}</div>
											</div>
										</div>

										<div class="task-col">
											<div class="task-text" style="opacity:{isOff ? 0.45 : 0.9}">{day.task}</div>
											{#if day.sub}
												<div class="task-sub">{day.sub}</div>
											{/if}
										</div>

										<div class="status-col">
											{#if day.tag}
												<span class={`tag ${TAG_MAP[day.tag] ?? ''}`}
													>{TAG_LABELS[day.tag] ?? ''}</span
												>
											{/if}
											{#if !isOff}
												<EnrollButton
													seed={makeAiCardSeed(day)}
													onOpenReview={(k) => openReview(k)}
												/>
												<button
													type="button"
													class="os-note-btn"
													aria-expanded={noteOpen}
													onclick={() => day.id && toggleNote(day.id)}
												>
													{hasN ? 'Note •' : 'Note'}
												</button>
												<select
													class={`status-select status-${st.status === 'done' ? 'done2' : st.status}`}
													aria-label={`Status for ${day.num}`}
													value={st.status}
													onchange={(e) =>
														day.id && changeStatus(day.id, e.currentTarget.value as DayStatus)}
												>
													<option value="todo">To do</option>
													<option value="inprog">In progress</option>
													<option value="done">Done</option>
													<option value="skip">Skip</option>
												</select>
											{/if}
										</div>
									</div>

									{#if noteOpen && !isOff}
										<NoteEditor
											{noteKey}
											scope="page"
											page="ai-product-engineer"
											title={`${day.num}: ${day.task}`}
											cardSeed={makeAiCardSeed(day)}
											compact={true}
										/>
									{/if}
								</div>
							{/if}
						{/each}
					</section>
				{/each}
			</div>
		</main>

		<footer class="site-footer">
			<span>6-week AI product engineer roadmap · local progress + IndexedDB notes</span>
			<nav class="footer-links" aria-label="Footer">
				<a href="/">Hub</a>
				<a href="/interview-questions.html">Interview Questions</a>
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
	{starterCandidates}
	focusCardKey={reviewFocusKey}
/>
<BackupSyncDialog open={syncOpen} onClose={() => (syncOpen = false)} onRestored={loadLocal} />

<style>
	.ai-page {
		--ai-bg: #0c0d10;
		--ai-surface: #181614;
		--ai-surface-hover: #211e1b;
		--ai-border: rgba(245, 241, 234, 0.085);
		--ai-text: #f5f1ea;
		--ai-muted: #9f988e;
		--ai-coral: #f0714d;
		--ai-ochre: #e5b54f;
		--ai-cerulean: #6ea8e5;
		--ai-sage: #7ec98f;
		--ai-plum: #d688a8;
		--ai-amber: #e8915a;
		--os-pill-accent-color: #f6a48c;
		--os-pill-accent-bg: rgba(240, 113, 77, 0.11);
		--os-pill-accent-border: rgba(240, 113, 77, 0.36);
		--os-pill-accent-hover-bg: rgba(240, 113, 77, 0.19);
		--os-pill-accent-hover-border: rgba(240, 113, 77, 0.62);
		--os-pill-badge-bg: rgba(240, 113, 77, 0.24);
		position: relative;
		isolation: isolate;
		font-family: var(--os-font-sans);
		background: var(--ai-bg);
		color: var(--ai-text);
		color-scheme: dark;
		min-height: 100vh;
		min-height: 100dvh;
		overflow-wrap: break-word;
		line-height: 1.5;
	}
	.ai-page *,
	.ai-page *::before,
	.ai-page *::after {
		box-sizing: border-box;
	}
	.skip-link {
		position: absolute;
		left: 1rem;
		top: -4rem;
		padding: 0.5rem 0.875rem;
		background: var(--ai-coral);
		color: #100f0e;
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		text-decoration: none;
		border-radius: 0.5rem;
		z-index: 30;
	}
	.skip-link:focus {
		top: 0.75rem;
	}
	.bg-ambient {
		position: fixed;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
		z-index: -1;
		background-color: #0c0d10;
		background-image:
			radial-gradient(ellipse 75% 45% at 50% -8%, rgba(255, 255, 255, 0.065), transparent 68%),
			linear-gradient(to right, rgba(255, 255, 255, 0.03) 1px, transparent 1px),
			linear-gradient(to bottom, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
		background-size: 100% 100%, 48px 48px, 48px 48px;
		-webkit-mask-image: radial-gradient(ellipse 90% 80% at 50% 30%, #000 35%, transparent 100%);
		mask-image: radial-gradient(ellipse 90% 80% at 50% 30%, #000 35%, transparent 100%);
	}
	.bg-orb {
		display: none;
	}
	.page-shell {
		position: relative;
		z-index: 10;
		max-width: 56rem;
		margin-inline: auto;
		padding: 1.75rem 1.25rem max(3rem, env(safe-area-inset-bottom, 0px));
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
		padding: 0.4rem 0.85rem;
		border-radius: 999px;
		border: 1px solid var(--ai-border);
		background: #171513;
		color: var(--ai-muted);
		font-size: 0.75rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		text-decoration: none;
		transition:
			border-color 0.15s ease,
			background 0.15s ease,
			color 0.15s ease;
	}
	.top-link:hover,
	.top-link[aria-current='page'] {
		color: var(--ai-text);
		border-color: rgba(240, 113, 77, 0.48);
		background: rgba(240, 113, 77, 0.12);
	}
	.eyebrow {
		font-size: 0.75rem;
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: var(--ai-coral);
		margin: 0 0 0.75rem;
	}
	.hero-title {
		font-size: clamp(2.1rem, 1.3rem + 4vw, 3.25rem);
		line-height: 1.08;
		font-weight: 800;
		letter-spacing: -0.03em;
		margin: 0 0 1rem;
	}
	.hero-highlight {
		color: var(--ai-coral);
		font-style: italic;
	}
	.hero-desc {
		max-width: 42rem;
		font-size: 0.92rem;
		line-height: 1.75;
		color: var(--ai-muted);
		margin: 0;
	}
	.meta-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 1rem;
	}
	.glass-pill {
		background: #181614;
		border: 1px solid var(--ai-border);
		padding: 0.375rem 0.75rem;
		border-radius: 999px;
		font-size: 0.75rem;
		color: rgba(245, 241, 234, 0.78);
	}
	.stats-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem;
		margin: 2rem 0;
	}
	@media (min-width: 768px) {
		.stats-grid {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
	.stat-card {
		background: var(--ai-surface);
		border: 1px solid var(--ai-border);
		border-radius: 14px;
		padding: 1rem;
		text-align: center;
		box-shadow: inset 0 1px 0 rgba(255, 248, 238, 0.05);
	}
	.stat-num {
		font-size: 1.875rem;
		font-weight: 700;
		margin-bottom: 0.25rem;
	}
	.stat-lbl {
		font-size: 0.72rem;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--ai-muted);
	}
	.prog-wrap {
		margin-bottom: 2rem;
	}
	.prog-head {
		display: flex;
		justify-content: space-between;
		font-size: 0.75rem;
		color: var(--ai-muted);
		margin-bottom: 0.5rem;
	}
	.progress-track {
		background: rgba(245, 241, 234, 0.08);
		border-radius: 99px;
		height: 5px;
		overflow: hidden;
	}
	.progress-fill {
		height: 100%;
		background: linear-gradient(90deg var(--in-oklab), var(--ai-coral), var(--ai-ochre));
		border-radius: 99px;
		transition: width 0.4s ease;
	}
	.intro-card {
		background: var(--ai-surface);
		border: 1px solid var(--ai-border);
		border-radius: 14px;
		padding: 1.25rem;
		margin-bottom: 2rem;
		box-shadow: inset 0 1px 0 rgba(255, 248, 238, 0.05);
	}
	.intro-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-bottom: 0.75rem;
	}
	.intro-h2 {
		font-size: 1rem;
		font-weight: 700;
		margin: 0;
	}
	.intro-p {
		font-size: 0.875rem;
		line-height: 1.75;
		color: var(--ai-muted);
		margin: 0;
	}
	.seo-topics {
		margin-top: 1.25rem;
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
	}
	.seo-pill {
		font-size: 0.75rem;
		padding: 0.3rem 0.65rem;
		border-radius: 999px;
		background: #12110f;
		border: 1px solid var(--ai-border);
		color: rgba(245, 241, 234, 0.8);
	}
	.phase-nav {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
		gap: 0.75rem;
		margin-bottom: 2rem;
	}
	.phase-link {
		display: block;
		text-decoration: none;
		padding: 1rem 1.125rem;
		border-radius: 14px;
		border: 1px solid var(--ai-border);
		background: var(--ai-surface);
		box-shadow: inset 0 1px 0 rgba(255, 248, 238, 0.04);
		transition:
			border-color 0.15s ease,
			background 0.15s ease,
			transform 0.15s ease;
	}
	.phase-link:hover {
		border-color: rgba(240, 113, 77, 0.4);
		background: var(--ai-surface-hover);
		transform: translateY(-2px);
	}
	.phase-link-kicker {
		display: block;
		color: var(--ai-muted);
		font-size: 0.68rem;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		margin-bottom: 0.4rem;
	}
	.phase-link-title {
		display: block;
		color: var(--ai-text);
		font-size: 1rem;
		font-weight: 600;
		margin-bottom: 0.35rem;
	}
	.phase-link-meta {
		display: block;
		color: var(--ai-muted);
		font-size: 0.78rem;
		line-height: 1.65;
	}
	.project-card {
		background: #191513;
		border: 1px solid rgba(240, 113, 77, 0.22);
		border-top: 2px solid var(--ai-coral);
		border-radius: 14px;
		padding: 1.25rem;
		margin-bottom: 2rem;
		box-shadow: inset 0 1px 0 rgba(255, 248, 238, 0.05);
	}
	.proj-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
		gap: 1.5rem;
	}
	.proj-h3 {
		font-size: 0.75rem;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--ai-coral);
		margin: 0 0 0.75rem;
	}
	.proj-ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.5rem;
		font-size: 0.875rem;
		color: rgba(245, 241, 234, 0.8);
	}
	.phase-section {
		margin-bottom: 1.75rem;
	}
	.phase-header {
		background: var(--ai-surface);
		border: 1px solid var(--ai-border);
		border-left: 2px solid var(--ai-coral);
		border-radius: 10px;
		padding: 0.75rem 1rem;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.phase-badge {
		font-size: 0.75rem;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		padding: 0.25rem 0.5rem;
		border-radius: 0.35rem;
		background: rgba(240, 113, 77, 0.12);
		border: 1px solid rgba(240, 113, 77, 0.28);
		color: #f6a48c;
	}
	.phase-h2 {
		font-size: 1rem;
		font-weight: 700;
		margin: 0;
	}
	.phase-goal {
		margin-left: auto;
		font-size: 0.75rem;
		color: var(--ai-muted);
	}
	.phase-summary {
		margin: 0.625rem 0 1rem;
		color: var(--ai-muted);
		font-size: 0.875rem;
		line-height: 1.7;
	}
	.glass-row {
		background: var(--ai-surface);
		border: 1px solid var(--ai-border);
		border-radius: 10px;
		padding: 0.75rem 1rem;
		margin-bottom: 0.5rem;
	}
	.glass-row.done {
		background: rgba(126, 201, 143, 0.055);
		border-color: rgba(126, 201, 143, 0.22);
	}
	.glass-row.done .task-text {
		text-decoration: line-through;
		opacity: 0.5;
	}
	.glass-row.off-row {
		opacity: 0.52;
	}
	.row-top {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
	}
	.day-col {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex: 0 0 9.5rem;
	}
	.day-name {
		font-size: 0.875rem;
		font-weight: 500;
	}
	.day-num {
		font-size: 0.75rem;
		color: var(--ai-muted);
	}
	.task-col {
		flex: 1 1 0;
		min-width: 0;
	}
	.task-text {
		font-size: 0.875rem;
		margin-bottom: 0.25rem;
	}
	.task-sub {
		font-size: 0.75rem;
		line-height: 1.6;
		color: var(--ai-muted);
	}
	.custom-check {
		position: relative;
		width: 22px;
		height: 22px;
		min-width: 22px;
		border-radius: 6px;
		border: 1px solid rgba(245, 241, 234, 0.24);
		background: rgba(245, 241, 234, 0.04);
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}
	.custom-check.checked {
		background: rgba(126, 201, 143, 0.18);
		border-color: rgba(126, 201, 143, 0.65);
	}
	.custom-check.checked::after {
		content: '';
		width: 10px;
		height: 6px;
		border-left: 2px solid var(--ai-sage);
		border-bottom: 2px solid var(--ai-sage);
		transform: rotate(-45deg) translateY(-1px);
	}
	.status-col {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-shrink: 0;
	}
	.status-select {
		background: #12110f;
		border: 1px solid rgba(245, 241, 234, 0.14);
		color: rgba(245, 241, 234, 0.9);
		border-radius: 8px;
		padding: 0.35rem 0.65rem;
		font: inherit;
		font-size: 0.8125rem;
		min-block-size: 2.25rem;
	}
	.status-select option {
		background: #181614;
		color: #f5f1ea;
	}
	.status-inprog {
		border-color: rgba(229, 181, 79, 0.55);
		color: #f0ca75;
	}
	.status-done2 {
		border-color: rgba(126, 201, 143, 0.55);
		color: #9ddcb0;
	}
	.status-skip {
		border-color: rgba(240, 113, 77, 0.45);
		color: #f6a48c;
	}
	.tag {
		font-size: 0.68rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		padding: 0.25rem 0.55rem;
		border-radius: 6px;
		font-weight: 500;
		white-space: nowrap;
	}
	.tag-build {
		background: rgba(126, 201, 143, 0.11);
		border: 1px solid rgba(126, 201, 143, 0.28);
		color: #9ddcb0;
	}
	.tag-learn {
		background: rgba(110, 168, 229, 0.11);
		border: 1px solid rgba(110, 168, 229, 0.28);
		color: #9ac3ef;
	}
	.tag-ship {
		background: rgba(229, 181, 79, 0.11);
		border: 1px solid rgba(229, 181, 79, 0.28);
		color: #f0ca75;
	}
	.tag-apply {
		background: rgba(214, 136, 168, 0.12);
		border: 1px solid rgba(214, 136, 168, 0.28);
		color: #e6acc4;
	}
	.tag-off {
		background: rgba(245, 241, 234, 0.04);
		border: 1px solid rgba(245, 241, 234, 0.08);
		color: var(--ai-muted);
	}
	.tag-prep {
		background: rgba(232, 145, 90, 0.12);
		border: 1px solid rgba(232, 145, 90, 0.28);
		color: #f2b185;
	}
	.tag-milestone {
		background: rgba(240, 113, 77, 0.11);
		border: 1px solid rgba(240, 113, 77, 0.28);
		color: #f6a48c;
	}
	.milestone-row {
		background: #191513;
		border: 1px solid rgba(240, 113, 77, 0.22);
		border-radius: 10px;
		padding: 0.75rem 1rem;
		margin: 0.5rem 0 1rem;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.milestone-txt {
		font-size: 0.875rem;
		color: #f6a48c;
		opacity: 0.94;
	}
	.site-footer {
		margin-top: 2.25rem;
		padding-top: 1.25rem;
		border-top: 1px solid rgba(245, 241, 234, 0.08);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem 1.25rem;
		color: var(--ai-muted);
		font-size: 0.8rem;
	}
	.footer-links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem 1rem;
	}
	.footer-links a {
		color: var(--ai-muted);
		text-decoration: none;
	}
	.footer-links a:hover {
		color: var(--ai-text);
	}
	@media (max-width: 38em) {
		.row-top {
			flex-direction: column;
		}
		.day-col {
			flex: none;
			width: 100%;
		}
		.status-col {
			width: 100%;
			justify-content: space-between;
			flex-wrap: wrap;
		}
	}
</style>
