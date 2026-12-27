import type { ComponentType } from "preact";
import type { Payload } from "../core/types";
import { reviveSchedule } from "../core/wire";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import { dataStatus, now, schedule, theme } from "../state/store";
import { Gallery } from "./gallery";
import { applyScenario, SCENARIOS } from "./scenarios";

interface DebugStart {
	clock: boolean;
	data: boolean;
	screen: ComponentType | null;
}

const HAS_OFFSET = /(?:Z|[+-]\d\d:\d\d)$/;

export async function bootDebug(): Promise<DebugStart> {
	const params = new URLSearchParams(location.search);
	const name = params.get("debug");

	// Applied first, so that now= can still move the clock of a scenario.
	const scenario = SCENARIOS.find((one) => one.name === name);
	if (scenario !== undefined) applyScenario(scenario);

	const sampled = name === "sample";
	const time = params.get("now") ?? (sampled ? "2026-12-27T12:05" : null);
	if (time !== null) {
		// The congress is in winter, when Berlin is one hour ahead of UTC.
		now.value = new Date(HAS_OFFSET.test(time) ? time : `${time}+01:00`);
	}

	const chosenTheme = params.get("theme");
	if (chosenTheme === "dark" || chosenTheme === "light") {
		theme.value = chosenTheme;
	}

	if (location.pathname === "/debug") {
		return { clock: true, data: true, screen: Gallery };
	}

	if (sampled) {
		schedule.value = reviveSchedule(sample as Payload);
		dataStatus.value = { phase: "ready", dataAt: now.value, problem: null };
	}

	return {
		clock: time !== null || scenario !== undefined,
		data: sampled || scenario !== undefined,
		screen: null,
	};
}
