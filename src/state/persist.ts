import type { Settings } from "../core/types";
import { currentSettings } from "./store";

export function loadSettings(): Settings {
	return currentSettings();
}

export function startPersistence(): void {}
