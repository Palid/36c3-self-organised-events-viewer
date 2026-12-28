import { currentDay } from "../core/days";
import type { Day, UrlState, View } from "../core/types";

const VIEWS: View[] = ["list", "table", "plan"];
const WHOLE_NUMBER = /^[1-9]\d*$/;

export type Layer = "details" | "filters";

export function parseUrl(search: string): UrlState {
	const params = new URLSearchParams(search);
	const day = String(params.get("day"));
	return {
		day: WHOLE_NUMBER.test(day) ? Number(day) : null,
		view: VIEWS.find((name) => name === params.get("view")) ?? null,
		text: params.get("q") ?? "",
		session: params.get("s") || null,
	};
}

export function formatUrl(state: UrlState, keep: URLSearchParams): string {
	const params = new URLSearchParams(keep);
	const own = {
		day: state.day,
		view: state.view,
		q: state.text,
		s: state.session,
	};
	for (const [name, value] of Object.entries(own)) {
		if (value) params.set(name, String(value));
		else params.delete(name);
	}
	return `?${params}`;
}

const withoutText = (search: string): string => {
	const params = new URLSearchParams(search);
	params.delete("q");
	return params.toString();
};

export const differsOnlyInText = (before: string, after: string): boolean =>
	before !== after && withoutText(before) === withoutText(after);

export const dayToOpen = (
	wanted: number | null,
	days: Day[],
	now: Date,
): number =>
	days.find((day) => day.index === wanted)?.index ?? currentDay(days, now);

export const dayToWrite = (
	shown: number,
	leftOut: number | null,
	today: number,
	sessionDay = shown,
): number | null => {
	// An address without a day opens the current day if that lists its session, else the session's own day.
	if (sessionDay !== shown) return shown;
	return shown === today || shown === leftOut ? null : shown;
};

export function linkStep(link: {
	selected: boolean;
	exists: boolean;
	fresh: boolean;
}): "abandon" | "open" | "remove" | "wait" {
	if (!link.selected) return "abandon";
	if (link.exists) return "open";
	return link.fresh ? "remove" : "wait";
}

export function nextStep(
	entry: { layer: Layer | null; session: string | null },
	open: { filters: boolean; session: string | null },
): "back" | "replace" | Layer {
	if (entry.layer === "filters" && !open.filters) return "back";
	if (entry.layer === "details" && open.session === null) return "back";
	if (open.filters && entry.layer !== "filters") return "filters";
	if (open.session !== null && entry.session === null) return "details";
	return "replace";
}

export function overlayToClose(
	leftLayer: Layer | null,
	open: { fieldsPanel: boolean; skipped: boolean },
): "fieldsPanel" | "skipped" | null {
	if (leftLayer === null) return null;
	if (open.skipped) return "skipped";
	return open.fieldsPanel ? "fieldsPanel" : null;
}
