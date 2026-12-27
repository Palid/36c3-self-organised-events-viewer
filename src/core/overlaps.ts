import { endOf } from "./time";
import type { Session } from "./types";

const ascending = (a: number, b: number) => a - b;

const countBelow = (sorted: number[], limit: number): number => {
	let low = 0;
	let high = sorted.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if ((sorted[middle] as number) < limit) low = middle + 1;
		else high = middle;
	}
	return low;
};

// The same rule as overlapsWith, for a whole schedule at once: of the saved sessions that start before a session's end, all overlap it but those that end by its start.
export const countOverlaps = (
	sessions: Session[],
	saved: Session[],
): Map<string, number> => {
	const starts = saved.map((s) => s.start.getTime()).sort(ascending);
	const ends = saved.map((s) => endOf(s).getTime()).sort(ascending);
	const savedIds = new Set(saved.map((s) => s.id));
	const counts = new Map<string, number>();
	for (const s of sessions) {
		const itself = savedIds.has(s.id) ? 1 : 0;
		const count =
			countBelow(starts, endOf(s).getTime()) -
			countBelow(ends, s.start.getTime() + 1) -
			itself;
		if (count > 0) counts.set(s.id, count);
	}
	return counts;
};

export const OVERLAPS = "Overlaps";

export const withSaved = (count: number): string =>
	`with ${count} saved ${count === 1 ? "session" : "sessions"}`;

export const overlapSentence = (count: number): string =>
	`${OVERLAPS} ${withSaved(count)}`;

export const savedNotice = (count: number): string =>
	`Saved. ${overlapSentence(count)}.`;

export const clashNotice = (count: number): string =>
	`${count} of your saved sessions ${count === 1 ? "overlaps another" : "overlap"}.`;
