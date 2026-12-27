import { effect } from "@preact/signals";
import { layout, resolvedTheme, systemTheme } from "./store";

function follow(query: string, apply: (matches: boolean) => void): void {
	const media = matchMedia(query);
	apply(media.matches);
	media.addEventListener("change", () => apply(media.matches));
}

export function startEnvironment(): void {
	// Safari on iOS gives a pressed control its :active style only on a page that listens for touches.
	document.addEventListener("touchstart", () => {}, { passive: true });
	follow("(min-width: 1080px)", (wide) => {
		layout.value = wide ? "desktop" : "phone";
	});
	follow("(prefers-color-scheme: dark)", (dark) => {
		systemTheme.value = dark ? "dark" : "light";
	});
	effect(() => {
		document.documentElement.dataset.theme = resolvedTheme.value;
	});
}
