export const HELP_TOOLTIP_WIDTH = 288;
const HELP_TOOLTIP_GAP = 8;
const VIEWPORT_PADDING = 16;
const VIEWPORT_SHADOW_INSET = 6;

function viewportHorizontalInset() {
	return VIEWPORT_PADDING + VIEWPORT_SHADOW_INSET;
}

export type HelpTooltipCoords = {
	top: number;
	left: number;
	width: number;
	originX: number;
	originY: number;
	placement: "top" | "bottom";
};

export function computeHelpTooltipCoords(
	trigger: DOMRect,
	bubbleHeight: number,
	viewportWidth: number,
	viewportHeight: number,
	bubbleWidth = HELP_TOOLTIP_WIDTH,
): HelpTooltipCoords {
	const horizontalInset = viewportHorizontalInset();
	const width = Math.min(bubbleWidth, viewportWidth - horizontalInset * 2);
	const iconCenterX = trigger.left + trigger.width / 2;

	let placement: "top" | "bottom" = "top";
	let top = trigger.top - HELP_TOOLTIP_GAP - bubbleHeight;

	const fitsAbove = top >= VIEWPORT_PADDING;
	const fitsBelow =
		trigger.bottom + HELP_TOOLTIP_GAP + bubbleHeight <= viewportHeight - VIEWPORT_PADDING;

	if (!fitsAbove && fitsBelow) {
		placement = "bottom";
		top = trigger.bottom + HELP_TOOLTIP_GAP;
	} else if (!fitsAbove && !fitsBelow) {
		top = Math.max(
			VIEWPORT_PADDING,
			Math.min(
				trigger.top - HELP_TOOLTIP_GAP - bubbleHeight,
				viewportHeight - VIEWPORT_PADDING - bubbleHeight,
			),
		);
	}

	if (placement === "bottom" && !fitsBelow && fitsAbove) {
		placement = "top";
		top = trigger.top - HELP_TOOLTIP_GAP - bubbleHeight;
	}

	top = Math.max(VIEWPORT_PADDING, Math.min(top, viewportHeight - VIEWPORT_PADDING - bubbleHeight));

	let left = iconCenterX - width / 2;
	left = Math.max(horizontalInset, Math.min(left, viewportWidth - horizontalInset - width));

	const originX = iconCenterX - left;
	const originY = placement === "top" ? bubbleHeight : 0;

	return { top, left, width, originX, originY, placement };
}

export function measureHelpTooltipWidth(viewportWidth?: number) {
	const width =
		viewportWidth ?? (typeof window !== "undefined" ? window.innerWidth : HELP_TOOLTIP_WIDTH);
	return Math.min(HELP_TOOLTIP_WIDTH, width - viewportHorizontalInset() * 2);
}

export function tooltipDurationMs(root: HTMLElement) {
	const raw = getComputedStyle(root).getPropertyValue("--help-tooltip-duration").trim();
	if (raw.endsWith("ms")) return Number.parseFloat(raw) || 420;
	if (raw.endsWith("s")) return (Number.parseFloat(raw) || 0.42) * 1000;
	return 420;
}
