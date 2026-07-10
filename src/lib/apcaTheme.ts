/** Cadorath brand palette — keep in sync with app.css */
export const BRAND = {
	blue: "#628296",
	navy: "#002b49",
	grey: "#28232a",
	green: "#525e3c",
	darkgreen: "#444d32",
	lightblue: "#7399b1",
	slate50: "#e6e7e8",
	slate200: "#bbbdc0",
	slate400: "#939597",
	white: "#ffffff",
} as const;

export const THEME_COLORS = {
	background: BRAND.slate50,
	foreground: BRAND.navy,
	card: BRAND.white,
	cardForeground: BRAND.navy,
	primary: BRAND.blue,
	primaryForeground: BRAND.white,
	secondary: BRAND.green,
	secondaryForeground: BRAND.white,
	muted: BRAND.slate50,
	mutedForeground: BRAND.slate400,
	accent: BRAND.lightblue,
	accentForeground: BRAND.white,
	destructive: "#9f0712",
	destructiveForeground: BRAND.white,
} as const;
