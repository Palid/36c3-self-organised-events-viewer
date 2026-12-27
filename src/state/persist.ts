import { effect } from "@preact/signals";
import type { Settings } from "../core/types";
import { parseSettings, SETTINGS_KEY, serializeSettings } from "./settings";
import { currentSettings } from "./store";

export function loadSettings(): Settings {
	const fallback = currentSettings();
	try {
		return parseSettings(localStorage.getItem(SETTINGS_KEY), fallback);
	} catch {
		return fallback;
	}
}

export function startPersistence(): void {
	effect(() => {
		const raw = serializeSettings(currentSettings());
		try {
			localStorage.setItem(SETTINGS_KEY, raw);
		} catch {
			// Storage can be full or blocked; the app works without remembering.
		}
	});
}
