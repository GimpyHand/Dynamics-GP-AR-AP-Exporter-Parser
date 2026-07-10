<script lang="ts">
	import { base } from "$app/paths";
	import type { Snippet } from "svelte";
	import HelpCircle from "lucide-svelte/icons/circle-help";

	let {
		title = "GP Converter",
		children,
	}: {
		title?: string;
		children?: Snippet;
	} = $props();

	let helpOpen = $state(false);
</script>

<header class="relative grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-3 sm:px-6 sm:py-4">
	<div class="justify-self-start">
		<img src="{base}/logo.svg" alt="Cadorath" class="h-12 w-auto sm:h-14" />
	</div>
	<h1 class="justify-self-center text-center text-2xl font-bold text-brand-grey lg:text-3xl">
		{title}
	</h1>
	<div class="justify-self-end">
		<button
			type="button"
			class="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
			aria-label="Help"
			aria-expanded={helpOpen}
			onclick={() => (helpOpen = !helpOpen)}
		>
			<HelpCircle class="h-5 w-5" />
		</button>
	</div>
</header>

{#if helpOpen}
	<div
		class="mx-4 mb-2 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground shadow-sm sm:mx-6"
		role="note"
	>
		<p class="font-medium text-foreground">How to use</p>
		<ul class="mt-2 list-disc space-y-1 pl-5">
			<li>Choose <strong>Detailed (AR)</strong> or <strong>Summary (AP)</strong>.</li>
			<li>Upload a Dynamics GP aged trial balance PDF.</li>
			<li>Convert, preview rows, then download the Excel workbook.</li>
			<li>AR mode: upload a <code class="text-xs">*_Parsed_Reviewed.xlsx</code> later to train corrections.</li>
		</ul>
	</div>
{/if}

{#if children}
	{@render children()}
{/if}
