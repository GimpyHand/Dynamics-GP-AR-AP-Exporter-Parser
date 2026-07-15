<script lang="ts">
	import { base } from "$app/paths";
	import type { Snippet } from "svelte";
	import {
		HELP_TOOLTIP_WIDTH,
		computeHelpTooltipCoords,
		measureHelpTooltipWidth,
		tooltipDurationMs,
	} from "$lib/help-tooltip";

	let {
		label = "How to use GP Converter",
		children,
	}: {
		label?: string;
		children: Snippet;
	} = $props();

	let rootEl = $state<HTMLSpanElement | null>(null);
	let triggerEl = $state<HTMLButtonElement | null>(null);
	let bubbleEl = $state<HTMLSpanElement | null>(null);

	let open = $state(false);
	let closing = $state(false);
	let bubbleOpen = $state(false);

	let popupTop = $state(-9999);
	let popupLeft = $state(-9999);
	let popupWidth = $state(HELP_TOOLTIP_WIDTH);
	let transformOrigin = $state("0px 0px");
	let placement = $state<"top" | "bottom">("top");
	let arrowLeft = $state("0px");

	const tooltipId = `help-tooltip-${Math.random().toString(36).slice(2)}`;
	let hideTimer: ReturnType<typeof setTimeout> | null = null;

	function clearHideTimer() {
		if (hideTimer !== null) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}
	}

	function updatePosition() {
		if (!triggerEl || !bubbleEl || !open) return;

		const triggerRect = triggerEl.getBoundingClientRect();
		const bubbleWidth = bubbleEl.offsetWidth;
		const bubbleHeight = bubbleEl.offsetHeight;
		const horizontalInset = 16 + 6;

		let next = computeHelpTooltipCoords(
			triggerRect,
			bubbleHeight,
			window.innerWidth,
			window.innerHeight,
			bubbleWidth,
		);

		if (next.left + bubbleWidth > window.innerWidth - horizontalInset) {
			next = { ...next, left: window.innerWidth - horizontalInset - bubbleWidth };
		}
		if (next.left < horizontalInset) {
			next = { ...next, left: horizontalInset };
		}

		next = {
			...next,
			width: bubbleWidth,
			originX: triggerRect.left + triggerRect.width / 2 - next.left,
			originY: next.placement === "top" ? bubbleHeight : 0,
		};

		popupTop = next.top;
		popupLeft = next.left;
		popupWidth = next.width;
		transformOrigin = `${next.originX}px ${next.originY}px`;
		placement = next.placement;
		arrowLeft = `${next.originX}px`;
	}

	function finishHide() {
		if (!open) return;
		closing = false;
		open = false;
		bubbleOpen = false;
		triggerEl?.removeAttribute("aria-describedby");
	}

	function hideTooltip() {
		if (!open || !bubbleEl || closing) return;

		closing = true;
		bubbleOpen = false;

		const duration = rootEl ? tooltipDurationMs(rootEl) : 420;
		const onTransitionEnd = (event: TransitionEvent) => {
			if (!bubbleEl || event.target !== bubbleEl || event.propertyName !== "transform") return;
			bubbleEl.removeEventListener("transitionend", onTransitionEnd);
			finishHide();
		};

		bubbleEl.addEventListener("transitionend", onTransitionEnd);
		clearHideTimer();
		hideTimer = setTimeout(() => {
			bubbleEl?.removeEventListener("transitionend", onTransitionEnd);
			finishHide();
		}, duration + 80);
	}

	async function showTooltip() {
		if (open && bubbleEl && closing) {
			clearHideTimer();
			closing = false;
			bubbleOpen = true;
			return;
		}
		if (open) return;

		open = true;
		closing = false;
		clearHideTimer();
		popupWidth = measureHelpTooltipWidth();
		triggerEl?.setAttribute("aria-describedby", tooltipId);

		await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
		updatePosition();

		requestAnimationFrame(() => {
			if (!open) return;
			bubbleOpen = true;
		});
	}

	function onBubbleTransitionEnd(event: TransitionEvent) {
		if (event.target !== bubbleEl || event.propertyName !== "transform" || !closing) return;
		finishHide();
	}

	$effect(() => {
		if (!open || closing) return;
		const reposition = () => updatePosition();
		window.addEventListener("resize", reposition);
		window.addEventListener("scroll", reposition, true);
		return () => {
			window.removeEventListener("resize", reposition);
			window.removeEventListener("scroll", reposition, true);
		};
	});
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
	bind:this={rootEl}
	class="help-tooltip-root absolute right-5 top-[22px]"
	class:is-open={open}
	data-help-tooltip
	onmouseleave={hideTooltip}
>
	<button
		bind:this={triggerEl}
		type="button"
		class="help-tooltip-trigger inline-flex items-center justify-center overflow-visible"
		aria-label={label}
		onmouseenter={() => void showTooltip()}
		onfocus={() => void showTooltip()}
		onblur={hideTooltip}
	>
		<img
			src="{base}/help-mario.svg"
			alt=""
			class="help-tooltip-icon block"
			width="36"
			height="36"
		/>
	</button>

	{#if open}
		<span
			class="help-tooltip-popup pointer-events-none fixed z-[1]"
			style:top="{popupTop}px"
			style:left="{popupLeft}px"
			style:width="{popupWidth}px"
		>
			<span
				bind:this={bubbleEl}
				id={tooltipId}
				role="tooltip"
				class="help-tooltip-bubble block"
				class:is-open={bubbleOpen}
				style:transform-origin={transformOrigin}
				data-placement={placement}
				ontransitionend={onBubbleTransitionEnd}
			>
				<span class="help-tooltip-arrow" data-placement={placement} style:left={arrowLeft}></span>
				<span class="help-tooltip-content">
					{@render children()}
				</span>
			</span>
		</span>
	{/if}
</span>
