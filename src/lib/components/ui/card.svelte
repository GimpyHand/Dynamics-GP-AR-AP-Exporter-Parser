<script lang="ts">
	import type { Snippet } from "svelte";
	import { cn } from "$lib/utils";

	let {
		class: className = "",
		children,
	}: {
		class?: string;
		children: Snippet;
	} = $props();
</script>

<div
	class={cn(
		"w-full rounded-2xl bg-white p-4 shadow-lg shadow-slate-200/60 sm:p-6",
		className,
	)}
>
	{@render children()}
</div>
