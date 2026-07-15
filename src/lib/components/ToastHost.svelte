<script lang="ts">
	import { fly } from "svelte/transition";
	import CircleCheck from "lucide-svelte/icons/circle-check";
	import { dismissToast, getToasts } from "$lib/toast.svelte.ts";

	const toasts = $derived(getToasts());
</script>

<div
	id="toast-container"
	role="status"
	aria-live="polite"
	aria-atomic="true"
	class="pointer-events-none fixed top-5 right-5 z-[120] flex max-w-[min(24rem,calc(100vw-2.5rem))] flex-col gap-3"
>
	{#each toasts as toast (toast.id)}
		<div
			class="pointer-events-auto flex items-start gap-3 rounded-xl bg-white p-4 shadow-2xl ring-1 ring-slate-200"
			transition:fly={{ x: 40, duration: 500 }}
		>
			<CircleCheck class="mt-0.5 h-5 w-5 shrink-0 text-green-600" aria-hidden="true" />
			<div class="min-w-0 flex-1">
				<p class="text-sm font-semibold text-brand-navy">{toast.title}</p>
				{#if toast.detail}
					<p class="mt-1 break-all text-xs text-muted-foreground">{toast.detail}</p>
				{/if}
			</div>
			<button
				type="button"
				class="shrink-0 rounded-md px-1 text-xs text-muted-foreground hover:text-brand-navy"
				aria-label="Dismiss notification"
				onclick={() => dismissToast(toast.id)}
			>
				×
			</button>
		</div>
	{/each}
</div>
