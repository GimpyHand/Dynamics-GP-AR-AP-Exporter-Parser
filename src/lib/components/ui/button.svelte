<script lang="ts">
	import type { Snippet } from "svelte";
	import { cn } from "$lib/utils";

	type Variant = "primary" | "secondary" | "outline" | "destructive";

	let {
		variant = "primary",
		class: className = "",
		disabled = false,
		type = "button",
		onclick,
		children,
	}: {
		variant?: Variant;
		class?: string;
		disabled?: boolean;
		type?: "button" | "submit" | "reset";
		onclick?: (e: MouseEvent) => void;
		children: Snippet;
	} = $props();

	const variants: Record<Variant, string> = {
		primary: "bg-accent text-accent-foreground hover:bg-primary shadow-sm",
		secondary: "bg-secondary text-secondary-foreground hover:bg-brand-darkgreen shadow-sm",
		outline: "border border-border bg-card hover:bg-muted text-foreground",
		destructive: "bg-destructive text-destructive-foreground shadow-sm",
	};
</script>

<button
	{type}
	{disabled}
	{onclick}
	class={cn(
		"inline-flex min-h-9 items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
		variants[variant],
		className,
	)}
>
	{@render children()}
</button>
