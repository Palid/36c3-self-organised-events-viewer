import type { ComponentType } from "preact";
import type { Payload } from "../core/types";
import { reviveSchedule } from "../core/wire";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import { dataStatus, now, schedule, theme } from "../state/store";

interface DebugStart {
	clock: boolean;
	data: boolean;
	screen: ComponentType | null;
}

const HAS_OFFSET = /(?:Z|[+-]\d\d:\d\d)$/;

export async function bootDebug(): Promise<DebugStart> {
	const params = new URLSearchParams(location.search);

	const time = params.get("now");
	if (time !== null) {
		// The congress is in winter, when Berlin is one hour ahead of UTC.
		now.value = new Date(HAS_OFFSET.test(time) ? time : `${time}+01:00`);
	}

	const chosenTheme = params.get("theme");
	if (chosenTheme === "dark" || chosenTheme === "light") {
		theme.value = chosenTheme;
	}

	const data = params.get("debug") === "sample";
	if (data) {
		schedule.value = reviveSchedule(sample as Payload);
		dataStatus.value = { phase: "ready", dataAt: now.value, problem: null };
	}

	return { clock: time !== null, data, screen: null };
}
