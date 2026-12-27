import { effect } from "@preact/signals";
import type { Settings } from "../core/types";
import {
	parseSettings,
	SETTINGS_KEY,
	serializeSettings,
	sharedSaved,
} from "./settings";
import { currentSettings, saved } from "./store";

function read(): string | null {
	try {
		return localStorage.getItem(SETTINGS_KEY);
	} catch {
		return null;
	}
}

export function loadSettings(): Settings {
	return parseSettings(read(), currentSettings());
}

export function startPersistence(): void {
	// A failed write leaves storage behind this tab, so only a change to it counts.
	let seen = read();
	// Writing back what was just read would replace the other tab's view and filters.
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

	const takeOverSaved = (): void => {
		const raw = read();
		if (raw === seen) return;
		seen = raw;
		const own = currentSettings();
		const next = sharedSaved(raw, own);
		if (next === own.saved) return;
		adopting = true;
		saved.value = new Set(next);
		adopting = false;
	};
	window.addEventListener("storage", (event) => {
		if (event.key === SETTINGS_KEY) takeOverSaved();
	});
	// A suspended tab can miss the storage event.
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") takeOverSaved();
	});
}
