<script lang="ts">
	import "../app.css";
	import HelpTooltip from "$lib/components/HelpTooltip.svelte";
	import ToastHost from "$lib/components/ToastHost.svelte";

	let { children } = $props();
</script>

<HelpTooltip>
	<p><strong>Report type</strong> — Choose Detailed (AR) or Summary (AP).</p>
	<p><strong>Convert</strong> — Upload a Dynamics GP aged trial balance PDF, then download Excel.</p>
</HelpTooltip>

<ToastHost />

{@render children()}
