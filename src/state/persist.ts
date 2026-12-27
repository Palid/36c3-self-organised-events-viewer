import { effect } from "@preact/signals";
import type { Settings } from "../core/types";
import {
	parseSettings,
	SETTINGS_KEY,
	serializeSettings,
	sharedSettings,
} from "./settings";
import { applySettings, currentSettings, startLanguages } from "./store";

function read(): string | null {
	let raw: string | null = null;
	try {
		raw = localStorage.getItem(SETTINGS_KEY);
	} catch {
		// Storage can be blocked; that counts as nothing stored.
	}
	return raw;
}

export function loadSettings(): Settings {
	return parseSettings(read(), currentSettings());
}

export function startPersistence(): void {
	// A failed write leaves storage behind this tab, so only a change to it counts.
	let seen = read();
	// Writing back what was just read would replace the other tab's view and other filters.
	let adopting = false;
	effect(() => {
		const raw = serializeSettings(currentSettings());
		if (adopting) return;
		try {
			localStorage.setItem(SETTINGS_KEY, raw);
			seen = raw;
		} catch {
			// Storage can be full or blocked; the app works without remembering.
		}
	});

	const takeOverShared = (): void => {
		const raw = read();
		if (raw === seen) return;
		seen = raw;
		const own = currentSettings();
		const next = sharedSettings(raw, own, startLanguages.value);
		if (next === own) return;
		adopting = true;
		applySettings(next);
		adopting = false;
	};
	window.addEventListener("storage", (event) => {
		if (event.key === SETTINGS_KEY) takeOverShared();
	});
	// A suspended tab can miss the storage event.
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") takeOverShared();
	});
}
