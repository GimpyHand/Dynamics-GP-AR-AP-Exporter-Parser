<script lang="ts">
	import { base } from "$app/paths";

	let { title = "GP Converter" }: { title?: string } = $props();
</script>

<!-- Markup copied from scrap-log records-page.ts — only title text differs -->
<header class="mb-0 flex items-center gap-4 min-[1381px]:mb-0">
	<div
		class="relative flex w-full flex-row items-start min-[1381px]:w-fit min-[1381px]:flex-col min-[1381px]:items-start"
	>
		<div class="header-logo-morph min-[1381px]:mb-[-35px]">
			<img src="{base}/Logo.png" alt="Logo" />
		</div>
		<h1
			data-header-title
			class="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-2xl font-bold leading-tight text-brand-grey min-[1381px]:pointer-events-auto min-[1381px]:static min-[1381px]:translate-none min-[1381px]:mt-2 min-[1381px]:w-[150px] min-[1381px]:text-center min-[1381px]:text-2xl min-[1381px]:leading-9 min-[1381px]:whitespace-nowrap"
		>
			{title}
		</h1>
	</div>
</header>
