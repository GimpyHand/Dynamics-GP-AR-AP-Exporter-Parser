<script lang="ts">
	import { base } from "$app/paths";
	import AppHeader from "$lib/components/AppHeader.svelte";
	import Button from "$lib/components/ui/button.svelte";
	import Card from "$lib/components/ui/card.svelte";
	import FileUp from "lucide-svelte/icons/file-up";
	import Loader2 from "lucide-svelte/icons/loader-circle";
	import Download from "lucide-svelte/icons/download";

	type Mode = "AR" | "AP";

	let mode = $state<Mode>("AR");
	let file = $state<File | null>(null);
	let dragOver = $state(false);
	let busy = $state(false);
	let errorMsg = $state("");
	let result = $state<{
		rows: number;
		fileName: string;
		xlsxBase64: string;
		preview: Record<string, unknown>[];
		appliedCorrections?: number;
	} | null>(null);

	function onFile(f: File | null) {
		errorMsg = "";
		result = null;
		file = f;
	}

	function onDrop(e: DragEvent) {
		e.preventDefault();
		dragOver = false;
		const f = e.dataTransfer?.files?.[0];
		if (f) onFile(f);
	}

	async function convert() {
		if (!file) {
			errorMsg = "Select a PDF first.";
			return;
		}
		busy = true;
		errorMsg = "";
		result = null;
		try {
			const body = new FormData();
			body.set("mode", mode);
			body.set("file", file);
			const res = await fetch(`${base}/api/convert`, { method: "POST", body });
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(data.message || data.error || `HTTP ${res.status}`);
			}
			result = {
				rows: data.rows,
				fileName: data.fileName,
				xlsxBase64: data.xlsxBase64,
				preview: data.preview || [],
				appliedCorrections: data.appliedCorrections,
			};
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
	}

	function download() {
		if (!result) return;
		const bin = Uint8Array.from(atob(result.xlsxBase64), (c) => c.charCodeAt(0));
		const blob = new Blob([bin], {
			type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		});
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = result.fileName;
		a.click();
		URL.revokeObjectURL(url);
	}

	async function ingestReview(f: File | null) {
		if (!f) return;
		const body = new FormData();
		body.set("file", f);
		const res = await fetch(`${base}/api/convert`, { method: "PUT", body });
		const data = await res.json().catch(() => ({}));
		if (!res.ok) {
			errorMsg = data.message || "Failed to ingest review workbook";
			return;
		}
		errorMsg = "";
		alert(
			data.updated
				? `Corrections saved (${data.entries} entries).`
				: "No corrections found in Review sheet.",
		);
	}

	const previewCols = $derived(result?.preview?.[0] ? Object.keys(result.preview[0]) : []);
</script>

<AppHeader />

<main class="w-full px-4 py-3 sm:px-6 sm:py-4">
	<div class="mx-auto w-full max-w-xl">
		<Card>
			<div class="flex flex-col gap-5">
				<section>
					<p class="mb-2 text-sm font-medium">Report type</p>
					<div class="flex flex-wrap gap-4" role="radiogroup" aria-label="Report type">
						<label class="inline-flex cursor-pointer items-center gap-2">
							<input
								type="radio"
								name="mode"
								value="AR"
								bind:group={mode}
								class="accent-accent"
							/>
							<span>Detailed (AR)</span>
						</label>
						<label class="inline-flex cursor-pointer items-center gap-2">
							<input
								type="radio"
								name="mode"
								value="AP"
								bind:group={mode}
								class="accent-accent"
							/>
							<span>Summary (AP)</span>
						</label>
					</div>
				</section>

				<section>
					<p class="mb-2 text-sm font-medium">PDF file</p>
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div
						class="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-8 transition-colors {dragOver
							? 'border-accent bg-accent/10'
							: 'border-border bg-muted/40'}"
						ondragover={(e) => {
							e.preventDefault();
							dragOver = true;
						}}
						ondragleave={() => (dragOver = false)}
						ondrop={onDrop}
					>
						<FileUp class="h-7 w-7 text-muted-foreground" />
						<p class="text-center text-sm text-muted-foreground">
							Drag & drop a GP aged report PDF, or
						</p>
						<label class="cursor-pointer">
							<span
								class="inline-flex min-h-9 items-center rounded-md border border-border bg-card px-4 py-2 text-sm font-semibold shadow-sm hover:bg-muted"
							>
								Browse…
							</span>
							<input
								type="file"
								accept="application/pdf,.pdf"
								class="sr-only"
								onchange={(e) => {
									const input = e.currentTarget;
									onFile(input.files?.[0] ?? null);
								}}
							/>
						</label>
						{#if file}
							<p class="break-all text-center text-sm font-medium text-brand-navy">
								{file.name}
							</p>
						{/if}
					</div>
				</section>

				<div class="flex flex-wrap gap-3">
					<Button onclick={convert} disabled={busy || !file}>
						{#if busy}
							<Loader2 class="h-4 w-4 animate-spin" />
							Converting…
						{:else}
							Convert
						{/if}
					</Button>
					{#if result}
						<Button variant="secondary" onclick={download}>
							<Download class="h-4 w-4" />
							Download Excel
						</Button>
					{/if}
				</div>

				{#if errorMsg}
					<p class="text-sm font-medium text-destructive" role="alert">{errorMsg}</p>
				{/if}

				{#if mode === "AR"}
					<section class="border-t border-border pt-4">
						<p class="mb-2 text-sm font-medium">Train AR corrections (optional)</p>
						<p class="mb-3 text-xs text-muted-foreground">
							Upload a <code>*_Parsed_Reviewed.xlsx</code> with filled
							<code>*_Corrected</code> columns. Fixes apply on future AR converts.
						</p>
						<label class="cursor-pointer">
							<span
								class="inline-flex min-h-9 items-center rounded-md border border-border bg-card px-4 py-2 text-sm font-semibold shadow-sm hover:bg-muted"
							>
								Upload reviewed workbook
							</span>
							<input
								type="file"
								accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
								class="sr-only"
								onchange={(e) => ingestReview(e.currentTarget.files?.[0] ?? null)}
							/>
						</label>
					</section>
				{/if}
			</div>
		</Card>
	</div>

	{#if result}
		<div class="mt-6 flex flex-col gap-4">
			<div class="rounded-xl border border-border bg-card p-4 shadow-sm">
				<p class="text-sm font-semibold text-foreground">
					Rows exported: {result.rows}
				</p>
				{#if result.appliedCorrections}
					<p class="mt-1 text-xs text-muted-foreground">
						Applied {result.appliedCorrections} saved correction(s).
					</p>
				{/if}
				<p class="mt-1 text-xs text-muted-foreground">{result.fileName}</p>
			</div>

			{#if result.preview.length}
				<div class="overflow-x-auto rounded-2xl border border-border bg-card shadow-lg shadow-[#bbbdc0]/60">
					<table class="min-w-full text-sm">
						<thead class="table-head sticky top-0">
							<tr>
								{#each previewCols as col}
									<th>{col}</th>
								{/each}
							</tr>
						</thead>
						<tbody>
							{#each result.preview as row}
								<tr class="border-t border-border">
									{#each previewCols as col}
										<td class="px-4 py-3 whitespace-nowrap">
											{row[col] ?? ""}
										</td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</div>
	{/if}
</main>
