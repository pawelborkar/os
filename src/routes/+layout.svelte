<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { updated } from '$app/state';
	import 'highlight.js/styles/base16/dracula.css';
	import '$lib/styles/shared-tools.css';
	import { syncStore } from '$lib/stores/sync.svelte';

	let { children }: { children: Snippet } = $props();

	beforeNavigate(({ willUnload, to }) => {
		if (updated.current && !willUnload && to?.url) {
			window.location.href = to.url.href;
		}
	});

	onMount(() => {
		void syncStore.init();

		const onVisibility = () => {
			if (document.visibilityState === 'hidden') {
				syncStore.flushIfDirty();
			} else if (document.visibilityState === 'visible') {
				syncStore.pullOnFocus();
			}
		};
		const onFocus = () => {
			syncStore.pullOnFocus();
		};
		const onOnline = () => {
			syncStore.flushIfDirty();
			syncStore.pullOnFocus();
		};
		const onPageHide = () => {
			syncStore.flushIfDirty();
		};

		const pollTimer = window.setInterval(() => {
			if (document.visibilityState === 'visible') {
				syncStore.pullOnFocus();
			}
		}, 20_000);

		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('focus', onFocus);
		window.addEventListener('online', onOnline);
		window.addEventListener('pagehide', onPageHide);

		return () => {
			window.clearInterval(pollTimer);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('focus', onFocus);
			window.removeEventListener('online', onOnline);
			window.removeEventListener('pagehide', onPageHide);
		};
	});
</script>

{@render children()}

{#if syncStore.toastMessage}
	<div
		class="os-sync-toast"
		class:os-sync-toast--error={syncStore.toastError}
		role="status"
		aria-live="polite"
	>
		<span>{syncStore.toastMessage}</span>
		<button type="button" onclick={() => syncStore.dismissToast()} aria-label="Dismiss notification">
			×
		</button>
	</div>
{/if}

<style>
	.os-sync-toast {
		position: fixed;
		right: 1rem;
		bottom: 1rem;
		z-index: 9999;
		display: inline-flex;
		align-items: center;
		gap: 0.65rem;
		max-width: min(26rem, calc(100vw - 2rem));
		padding: 0.65rem 0.9rem;
		border-radius: 12px;
		border: 1px solid rgba(147, 197, 253, 0.45);
		background: #12151f;
		color: #e2e8f0;
		font-size: 0.84rem;
		box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
	}

	.os-sync-toast--error {
		border-color: rgba(248, 113, 113, 0.55);
		color: #fecaca;
	}

	.os-sync-toast button {
		border: 0;
		background: transparent;
		color: inherit;
		font-size: 1.1rem;
		line-height: 1;
		cursor: pointer;
		opacity: 0.75;
		padding: 0.1rem 0.25rem;
	}

	.os-sync-toast button:hover {
		opacity: 1;
	}
</style>
