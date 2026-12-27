import { BY_TIME, type Group, type Sort } from "./query";
import { formatTime, jumpLabel } from "./time";
import { nowOffset, type Timeline } from "./timeline";
import type { Layout, View } from "./types";

export type JumpMode = "list" | "table" | "condensed" | "grid";

export const jumpMode = (view: View, layout: Layout): JumpMode => {
	if (view === "list") return "list";
	if (layout === "phone") return "condensed";
	return view === "table" ? "table" : "grid";
};

export const JUMP_OFFSET: Record<JumpMode, number> = {
	list: 0,
	table: 38,
	condensed: 50,
	grid: 52,
};
export const GRID_NOW_OFFSET = 160;
export const SPY_OFFSET = 60;

export const groupJump = (group: Group): string => {
	if (group.id === "now") return "Now";
	if (group.id === "over") return "Finished";
	return `${formatTime(new Date(Number(group.id))).slice(0, 2)}:00`;
};

export const listJumps = (groups: Group[]): string[] => [
	...new Set(groups.map(groupJump)),
];

export const rowJumps = (
	groups: Group[],
	now: Date,
	sort: Sort,
): Map<string, string> => {
	const jumps = new Map<string, string>();
	if (sort.key !== BY_TIME.key) return jumps;
	const seen = new Set<string>();
	for (const s of groups.flatMap((group) => group.sessions)) {
		const label = jumpLabel(s, now);
		if (!seen.has(label)) jumps.set(s.id, label);
		seen.add(label);
	}
	return jumps;
};

export const gridJumps = (timeline: Timeline, now: Date): string[] => {
	if (!timeline.height) return [];
	const offset = nowOffset(timeline, now);
	const hours = [
		...new Set(
			timeline.marks.filter((mark) => mark.full).map((mark) => mark.label),
		),
	];
	return offset >= 0 && offset <= timeline.height ? ["Now", ...hours] : hours;
};

export const jumpLabels = (
	mode: JumpMode,
	source: {
		listGroups: Group[];
		rowGroups: Group[];
		timeline: Timeline;
		now: Date;
		sort: Sort;
	},
): string[] => {
	if (mode === "list") return listJumps(source.listGroups);
	if (mode === "grid") return gridJumps(source.timeline, source.now);
	return [...rowJumps(source.rowGroups, source.now, source.sort).values()];
};

export const activeJump = (labels: string[], spy: string): string =>
	labels.includes(spy) ? spy : (labels[0] ?? "");
