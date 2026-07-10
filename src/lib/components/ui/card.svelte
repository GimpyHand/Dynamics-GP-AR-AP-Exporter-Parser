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
		"rounded-2xl bg-card p-4 shadow-lg shadow-[#bbbdc0]/60 sm:p-6",
		className,
	)}
>
	{@render children()}
</div>
