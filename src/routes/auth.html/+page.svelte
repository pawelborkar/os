<script lang="ts">
	import { onMount } from 'svelte';
	import BackupSyncDialog from '$lib/components/BackupSyncDialog.svelte';
	import NoteEditor from '$lib/components/NoteEditor.svelte';
	import ReviewDialog from '$lib/components/ReviewDialog.svelte';
	import rawSections from '$lib/data/authChecklist.json';
	import type { AuthSection, AuthTask } from '$lib/data/types';
	import { studyStore } from '$lib/stores/study.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';

	const STORAGE_KEY = 'auth_checklist_v1';
	const SECTIONS = rawSections as AuthSection[];

	let checked = $state<Record<string, boolean>>({});
	let openGroups = $state<Record<string, boolean>>({ g1: true });
	let openNotes = $state<Record<string, boolean>>({});
	let reviewOpen = $state(false);
	let syncOpen = $state(false);

	function loadLocal() {
		try {
			const raw = localStorage.getItem(STORAGE_KEY);
			if (raw) {
				const s = JSON.parse(raw);
				checked = s.checked || {};
				openGroups = s.open || { g1: true };
			}
		} catch {
			// Ignore malformed storage
		}
	}

	function saveLocal() {
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify({ checked, open: openGroups }));
			syncStore.markChecklistChanged(STORAGE_KEY);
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

	const allIds = SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.tasks.map((t) => t.id)));
	const doneCount = $derived(allIds.filter((id) => checked[id]).length);
	const overallPct = $derived(allIds.length ? Math.round((doneCount / allIds.length) * 100) : 0);
	const overallColor = $derived(
		overallPct < 40 ? 'var(--accent)' : overallPct < 75 ? 'var(--blue)' : 'var(--warn)'
	);

	function toggleTask(id: string) {
		checked = { ...checked, [id]: !checked[id] };
		saveLocal();
	}

	function toggleGroup(id: string) {
		openGroups = { ...openGroups, [id]: !openGroups[id] };
		saveLocal();
	}

	function toggleNote(id: string) {
		openNotes = { ...openNotes, [id]: !openNotes[id] };
	}

	function resetAll() {
		if (!window.confirm('Reset all auth checklist progress?')) return;
		checked = {};
		saveLocal();
	}

	function makeCardSeed(sec: AuthSection, groupTitle: string, task: AuthTask) {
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

	const starterCandidates = SECTIONS.flatMap((s) =>
		s.groups.flatMap((g) => g.tasks.map((t) => makeCardSeed(s, g.title, t)))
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
				'@id': 'https://os.pawel.in/auth.html#primaryimage',
				url: 'https://os.pawel.in/assets/og/og-auth.png',
				width: 1200,
				height: 630,
				caption: 'Auth Mastery & Security Checklist'
			},
			{
				'@type': 'BreadcrumbList',
				'@id': 'https://os.pawel.in/auth.html#breadcrumb',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: 'Hub', item: 'https://os.pawel.in/' },
					{
						'@type': 'ListItem',
						position: 2,
						name: 'Auth Mastery',
						item: 'https://os.pawel.in/auth.html'
					}
				]
			},
			{
				'@type': 'WebPage',
				'@id': 'https://os.pawel.in/auth.html#webpage',
				url: 'https://os.pawel.in/auth.html',
				name: 'Auth Mastery Checklist: JWT, Refresh Tokens & Security',
				description:
					'Interactive authentication checklist for JWT internals, bcrypt and Argon2 password hashing, refresh token rotation, httpOnly cookies, FastAPI protected routes, and auth security interviews.',
				isPartOf: { '@id': 'https://os.pawel.in/#website' },
				primaryImageOfPage: { '@id': 'https://os.pawel.in/auth.html#primaryimage' },
				breadcrumb: { '@id': 'https://os.pawel.in/auth.html#breadcrumb' },
				datePublished: '2026-11-25',
				dateModified: '2026-11-30',
				inLanguage: 'en'
			}
		]
	})}<\/script>`;
</script>

<svelte:head>
	<title>Auth Mastery Checklist: JWT, Refresh Tokens &amp; Security</title>
	<meta
		name="description"
		content="Interactive authentication checklist: JWT HS256/RS256, Argon2 &amp; bcrypt hashing, refresh token rotation, httpOnly SameSite cookies, CSRF/XSS, and FastAPI RBAC."
	/>
	<meta name="author" content="Pawel" />
	<meta
		name="robots"
		content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"
	/>
	<meta name="theme-color" content="#0e0f14" />
	<link rel="canonical" href="https://os.pawel.in/auth.html" />
	<meta property="og:type" content="website" />
	<meta property="og:locale" content="en_US" />
	<meta property="og:site_name" content="Pawel's Trackers Hub" />
	<meta property="og:url" content="https://os.pawel.in/auth.html" />
	<meta property="og:title" content="Auth Mastery Checklist: JWT, Refresh Tokens &amp; Security" />
	<meta
		property="og:description"
		content="Study web authentication from first principles: JWT signing (HS256/RS256), Argon2/bcrypt hashing, refresh token rotation, httpOnly cookies, and production security edge cases."
	/>
	<meta property="og:image" content="https://os.pawel.in/assets/og/og-auth.png" />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="Auth Mastery Checklist: JWT, Refresh Tokens &amp; Security" />
	<meta name="twitter:image" content="https://os.pawel.in/assets/og/og-auth.png" />
	{@html jsonLd}
</svelte:head>

<div class="auth-page">
	<a class="skip-link" href="#main-content">Skip to main content</a>
	<div class="container">
		<header>
			<nav class="top-links" aria-label="Primary">
				<a class="top-link" href="/">All Trackers</a>
				<a class="top-link" href="/interview-questions.html">Interview Questions</a>
				<a class="top-link" href="/ai-product-engineer.html">AI Engineer Roadmap</a>
				<a class="top-link" href="/backend.html">Backend Stack</a>
				<a class="top-link" href="/auth.html" aria-current="page">Auth Mastery</a>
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
					<div class="eyebrow">Pawel · Auth Mastery</div>
					<h1>Auth from <em>Scratch</em><br />Confidence Checklist</h1>
					<div class="header-sub">
						understand it · build it · explain it · know what breaks it
					</div>
				</div>
				<div class="overall-progress">
					<div class="overall-pct" style="color:{overallColor}">{overallPct}%</div>
					<div class="overall-label">mastered</div>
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
				<h2 class="intro-title" id="auth-overview-title">
					Authentication &amp; API Security Roadmap Overview
				</h2>
				<p class="intro-copy">
					Master web authentication from first principles: compare stateful sessions with stateless
					JWTs (HS256/RS256, exp/iat/sub/jti claims), implement bcrypt or Argon2 password hashing
					with constant-time comparison, build refresh token rotation with httpOnly SameSite cookies,
					protect FastAPI routes with RBAC, and defend against alg:none, XSS, CSRF, and token-reuse
					attacks.
				</p>
				<div class="tech-pills">
					<span class="tech-pill">JWT (HS256 / RS256)</span>
					<span class="tech-pill">bcrypt &amp; Argon2</span>
					<span class="tech-pill">Refresh Token Rotation</span>
					<span class="tech-pill">httpOnly &amp; SameSite Cookies</span>
					<span class="tech-pill">FastAPI OAuth2 &amp; RBAC</span>
					<span class="tech-pill">XSS, CSRF &amp; Redis Blocklist</span>
				</div>
			</section>

			{#if overallPct === 100}
				<div class="confidence-banner" role="status" aria-live="polite">
					◆ You can confidently say you know auth and can implement it from scratch.
				</div>
			{/if}

			<div class="legend" aria-label="Checklist legend">
				<div class="legend-item">
					<div class="legend-dot" style="background:var(--blue)"></div>
					understand
				</div>
				<div class="legend-item">
					<div class="legend-dot" style="background:var(--accent)"></div>
					build
				</div>
				<div class="legend-item">
					<div class="legend-dot" style="background:var(--warn)"></div>
					explain cold
				</div>
				<div class="legend-item">
					<div class="legend-dot" style="background:var(--danger)"></div>
					know what breaks it
				</div>
			</div>

			<nav class="section-nav" aria-label="Jump to auth sections">
				{#each SECTIONS as sec}
					{@const sIds = sec.groups.flatMap((g) => g.tasks.map((t) => t.id))}
					{@const sDone = sIds.filter((id) => checked[id]).length}
					<a class="section-link" href={`#section-${sec.id}`}>
						<span class="section-link-kicker">Section {sec.num}</span>
						<span class="section-link-title">{sec.title}</span>
						<span class="section-link-meta">{sec.summary} {sDone}/{sIds.length} complete.</span>
					</a>
				{/each}
			</nav>

			<div id="checklist">
				{#each SECTIONS as sec}
					{@const sIds = sec.groups.flatMap((g) => g.tasks.map((t) => t.id))}
					{@const sDone = sIds.filter((id) => checked[id]).length}
					{@const sPct = sIds.length ? (sDone / sIds.length) * 100 : 0}
					<section class="section" id={`section-${sec.id}`}>
						<div class="section-header">
							<span class="section-num">SECTION {sec.num}</span>
							<h2 class="section-title">{sec.title}</h2>
							<span class="section-sub">{sec.range} · {sDone}/{sIds.length}</span>
						</div>
						<p class="section-summary">{sec.summary}</p>
						<div class="section-bar"><div class="section-bar-fill" style="width:{sPct}%"></div></div>

						{#each sec.groups as group}
							{@const gDone = group.tasks.filter((t) => checked[t.id]).length}
							{@const gPct = group.tasks.length ? (gDone / group.tasks.length) * 100 : 0}
							{@const allDone = gDone === group.tasks.length && group.tasks.length > 0}
							{@const isOpen = Boolean(openGroups[group.id])}
							<div class="group" class:open={isOpen} class:all-done={allDone}>
								<h3 class="group-heading">
									<button
										type="button"
										class="group-header"
										aria-expanded={isOpen}
										onclick={() => toggleGroup(group.id)}
									>
										<span class="group-title">{group.title}</span>
										<div class="mini-bar"><div class="mini-fill" style="width:{gPct}%"></div></div>
										<span class="group-stats">{gDone}/{group.tasks.length}</span>
										<span class="chevron" aria-hidden="true">▾</span>
									</button>
								</h3>
								{#if isOpen}
									<div class="group-body">
										{#each group.tasks as t}
											{@const ic = Boolean(checked[t.id])}
											{@const noteKey = `page:auth:${t.id}`}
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
														<span class="task-content">
															<span class="task-text">{t.text}</span>
															{#if t.note}
																<span class="task-note">{t.note}</span>
															{/if}
														</span>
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
														page="auth"
														title={t.text}
														cardSeed={makeCardSeed(sec, group.title, t)}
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

			<button type="button" class="reset-btn" onclick={resetAll}>↺ reset all</button>
		</main>

		<footer class="footer">
			<div>
				done = you built it, explained it out loud, and know what breaks it · not "I read about it"
			</div>
			<nav class="footer-links" aria-label="Footer">
				<a href="/">Hub</a>
				<a href="/interview-questions.html">Interview Questions</a>
				<a href="/ai-product-engineer.html">AI Engineer</a>
				<a href="/backend.html">Backend Stack</a>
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
	.auth-page {
		--type-scale: 1.25;
		--surface: rgba(26, 30, 40, 0.62);
		--surface2: rgba(31, 36, 48, 0.78);
		--border: rgba(255, 255, 255, 0.14);
		--text: #f8f4ee;
		--muted: rgba(248, 244, 238, 0.68);
		--dim: rgba(255, 255, 255, 0.08);
		--accent: #77d7f8;
		--warn: #ffbd67;
		--blue: #94abff;
		--danger: #ff8a8a;
		--done-text: rgba(248, 244, 238, 0.42);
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
	.auth-page *,
	.auth-page *::before,
	.auth-page *::after {
		box-sizing: border-box;
	}
	.container {
		max-width: 48rem;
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
		background: var(--accent);
		color: #02110d;
		font-size: calc(0.625rem * var(--type-scale));
		font-weight: 600;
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
		border-color: rgba(119, 215, 248, 0.48);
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
	.eyebrow {
		font-size: calc(0.5625rem * var(--type-scale));
		letter-spacing: 0.22em;
		text-transform: uppercase;
		color: var(--muted);
		margin-bottom: 0.5rem;
	}
	h1 {
		margin: 0;
		font-size: clamp(1.75rem, 1.15rem + 2.5vw, 2.5rem);
		font-weight: 700;
		line-height: 1.15;
	}
	h1 em {
		font-style: italic;
		color: var(--accent);
	}
	.header-sub {
		font-size: calc(0.625rem * var(--type-scale));
		color: var(--muted);
		margin-top: 0.625rem;
	}
	.overall-progress {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 26px;
		padding: 0.9rem 1.125rem;
		min-width: 9.5rem;
		text-align: right;
		flex-shrink: 0;
	}
	.overall-pct {
		font-size: calc(2.125rem * var(--type-scale));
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
	.section-bar,
	.mini-bar {
		height: 4px;
		border-radius: 999px;
		background: var(--dim);
		overflow: hidden;
	}
	.overall-bar {
		margin-top: 0.625rem;
	}
	.section-bar {
		margin-bottom: 0.875rem;
	}
	.mini-bar {
		width: 2.75rem;
		flex-shrink: 0;
	}
	.overall-bar-fill,
	.section-bar-fill,
	.mini-fill {
		height: 100%;
		border-radius: 999px;
		background: var(--accent);
		transition: width 0.4s ease;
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
		color: var(--accent);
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
	.confidence-banner {
		border: 1px solid rgba(119, 215, 248, 0.35);
		background: rgba(119, 215, 248, 0.12);
		border-radius: 16px;
		padding: 0.85rem 1rem;
		margin-bottom: 1rem;
		font-weight: 600;
		color: var(--accent);
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem 1.25rem;
		margin-bottom: 1.25rem;
		font-size: calc(0.6rem * var(--type-scale));
		color: var(--muted);
	}
	.legend-item {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
	}
	.legend-dot {
		width: 0.55rem;
		height: 0.55rem;
		border-radius: 999px;
	}
	.section-nav {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
		gap: 0.625rem;
		margin-bottom: 1.75rem;
	}
	.section-link {
		display: block;
		padding: 0.875rem 1rem;
		border-radius: 24px;
		border: 1px solid var(--border);
		background: var(--surface);
		text-decoration: none;
	}
	.section-link-kicker {
		display: block;
		font-size: calc(0.5rem * var(--type-scale));
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--muted);
		margin-bottom: 0.35rem;
	}
	.section-link-title {
		display: block;
		font-size: calc(0.6875rem * var(--type-scale));
		font-weight: 600;
		color: var(--text);
		margin-bottom: 0.3rem;
	}
	.section-link-meta {
		display: block;
		color: var(--muted);
		font-size: calc(0.5625rem * var(--type-scale));
		line-height: 1.6;
	}
	.section {
		margin-bottom: 2.25rem;
		scroll-margin-top: 1rem;
	}
	.section-header {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.75rem;
		padding: 0 0.25rem 0.75rem;
		border-bottom: 1px solid rgba(255, 255, 255, 0.1);
		margin-bottom: 0.35rem;
	}
	.section-num {
		font-size: calc(0.5625rem * var(--type-scale));
		color: var(--muted);
		letter-spacing: 0.2em;
	}
	.section-title {
		margin: 0;
		font-size: calc(1rem * var(--type-scale));
		font-weight: 700;
		color: var(--accent);
	}
	.section-sub {
		font-size: calc(0.5625rem * var(--type-scale));
		color: var(--muted);
		margin-left: auto;
	}
	.section-summary {
		margin: 0.4rem 0 0.875rem;
		color: var(--muted);
		font-size: calc(0.625rem * var(--type-scale));
		line-height: 1.75;
	}
	.group {
		border: 1px solid var(--border);
		border-radius: 26px;
		margin-bottom: 0.5rem;
		overflow: hidden;
		background: var(--surface);
	}
	.group-heading {
		margin: 0;
		font: inherit;
	}
	.group-header {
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
	.group-header:hover {
		background: var(--surface2);
	}
	.group-tag {
		font-size: calc(0.5625rem * var(--type-scale));
		letter-spacing: 0.1em;
		color: var(--muted);
	}
	.group-title {
		font-size: calc(0.71875rem * var(--type-scale));
		font-weight: 500;
		flex: 1 1 0;
		min-width: 0;
	}
	.group-stats {
		font-size: calc(0.625rem * var(--type-scale));
		color: var(--muted);
	}
	.chevron {
		font-size: calc(0.5rem * var(--type-scale));
		color: var(--muted);
		transition: transform 0.2s ease;
	}
	.group.open .chevron {
		transform: rotate(180deg);
	}
	.group-body {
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
		background: var(--accent);
		border-color: var(--accent);
		color: #000;
	}
	.task.checked .task-cb::after {
		content: '✓';
	}
	.task-content {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}
	.task-text {
		font-size: calc(0.6875rem * var(--type-scale));
		color: rgba(248, 244, 238, 0.92);
		line-height: 1.55;
	}
	.task.checked .task-text {
		color: var(--done-text);
		text-decoration: line-through;
	}
	.task-note {
		font-size: calc(0.5625rem * var(--type-scale));
		color: var(--muted);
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
	.badge-understand {
		color: var(--blue);
		border: 1px solid rgba(148, 171, 255, 0.35);
		background: rgba(148, 171, 255, 0.1);
	}
	.badge-build {
		color: var(--accent);
		border: 1px solid rgba(119, 215, 248, 0.35);
		background: rgba(119, 215, 248, 0.1);
	}
	.badge-explain {
		color: var(--warn);
		border: 1px solid rgba(255, 189, 103, 0.35);
		background: rgba(255, 189, 103, 0.1);
	}
	.badge-danger {
		color: var(--danger);
		border: 1px solid rgba(255, 138, 138, 0.35);
		background: rgba(255, 138, 138, 0.1);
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
		margin: 1.5rem auto 2.5rem;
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
