<script lang="ts">
	import 'highlight.js/styles/base16/dracula.css';
	import '$lib/styles/shared-tools.css';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

{@render children()}
