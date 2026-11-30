<script lang="ts">
	import '$lib/styles/shared-tools.css';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

{@render children()}
