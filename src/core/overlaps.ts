import { overlapsWith } from "./query";
import {
	endOf,
	endsOnLaterDay,
	formatEnd,
	formatSpan,
	formatTime,
	formatWeekday,
	formatWithDay,
} from "./time";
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

const OVERLAPS = "Overlaps";

const withSaved = (count: number): string =>
	`with ${count} saved ${count === 1 ? "session" : "sessions"}`;

const overlapSentence = (count: number): string =>
	`${OVERLAPS} ${withSaved(count)}`;

export const savedNotice = (count: number): string =>
	`Saved. ${overlapSentence(count)}.`;

const MINUTE = 60_000;
const from = (s: Session) => s.start.getTime();
const to = (s: Session) => endOf(s).getTime();

type Span = [number, number];

const sharedSpan = (a: Session, b: Session): Span => [
	Math.max(from(a), from(b)),
	Math.min(to(a), to(b)),
];

const mergeSpans = (spans: Span[]): Span[] => {
	const merged: Span[] = [];
	for (const [start, end] of spans.toSorted((a, b) => a[0] - b[0])) {
		const last = merged.at(-1);
		if (last && start <= last[1]) last[1] = Math.max(last[1], end);
		else merged.push([start, end]);
	}
	return merged;
};

export const sharedMinutes = (a: Session, b: Session): number => {
	const [start, end] = sharedSpan(a, b);
	return Math.max(0, (end - start) / MINUTE);
};

export interface Part {
	at: number;
	length: number;
}

export const overlapParts = (
	s: Session,
	others: Session[],
): { minutes: number; parts: Part[] } => {
	const merged = mergeSpans(
		others
			.filter((o) => o.id !== s.id && sharedMinutes(s, o) > 0)
			.map((o) => sharedSpan(s, o)),
	);
	const whole = to(s) - from(s);
	return {
		minutes:
			merged.reduce((sum, [start, end]) => sum + (end - start), 0) / MINUTE,
		parts: merged.map(([start, end]) => ({
			at: ((start - from(s)) / whole) * 100,
			length: ((end - start) / whole) * 100,
		})),
	};
};

export interface Overlap {
	others: Session[];
	minutes: number;
	parts: Part[];
	tag: string;
	share: string;
	against: string;
}

export const overlapOf = (s: Session, saved: Session[]): Overlap => {
	const others = overlapsWith(s, saved);
	const { minutes, parts } = overlapParts(s, others);
	return {
		others,
		minutes,
		parts,
		tag: `${formatSpan(minutes)} overlap`,
		share:
			minutes >= s.minutes
				? `All ${formatSpan(s.minutes)}`
				: `${minutes} of ${s.minutes} min`,
		against:
			others.length === 1
				? (others[0] as Session).title
				: `${others.length} sessions`,
	};
};

export const describeOverlap = (s: Session, other: Session): string => {
	const span = formatSpan(sharedMinutes(s, other));
	if (from(other) >= from(s) && to(other) <= to(s))
		return "All of it runs during this one.";
	if (from(other) < from(s) && to(other) > to(s))
		return "It runs before, during and after this one.";
	return from(other) < from(s)
		? `Its last ${span} run into this one.`
		: `Its first ${span} run during this one.`;
};

// Over several days the bars do not tell when the other session is.
export const otherTimes = (s: Session, other: Session): string =>
	endsOnLaterDay(s) || endsOnLaterDay(other)
		? `${formatWithDay(other.start)} to ${formatEnd(other)}`
		: "";

export const recordingNote = (s: Session): string => {
	if (s.recorded === null) return "";
	return s.recorded ? "Recorded, so you can watch it later." : "Not recorded.";
};

export const overlapHeading = (count: number, isSaved: boolean): string => {
	if (count === 0) return "No overlaps left";
	const what = count === 1 ? "a saved session" : `${count} saved sessions`;
	return `${isSaved ? "Overlaps" : "Would overlap"} ${what}`;
};

export const shortOverlap = (
	s: Session,
	other: Session,
): { text: string; notRecorded: boolean } => ({
	text: `${formatSpan(sharedMinutes(s, other))} overlap`,
	notRecorded: other.recorded === false,
});

export const keepLabel = (count: number): string =>
	`Keep this, unsave ${count}`;

export const undoLabel = (count: number): string => `Undo, save ${count} again`;

export const justSavedHeading = (count: number): string =>
	`Saved, but it overlaps ${count === 1 ? "another one" : `${count} others`}`;

export interface Axis {
	ticks: { label: string; at: number }[];
	bar: (s: Session) => Part;
}

const MOST_TICKS = 6;

const tickStep = (span: number): number => {
	const hour = 60 * MINUTE;
	if (span <= 2 * hour) return 30 * MINUTE;
	const step = [1, 2, 3, 6, 12]
		.map((hours) => hours * hour)
		.find((step) => span / step <= MOST_TICKS);
	return step ?? Math.ceil(span / (MOST_TICKS * 24 * hour)) * 24 * hour;
};

export const overlapAxis = (sessions: Session[]): Axis => {
	const half = 30 * MINUTE;
	const low = Math.floor(Math.min(...sessions.map(from)) / half) * half;
	const high = Math.ceil(Math.max(...sessions.map(to)) / half) * half;
	const step = tickStep(high - low);
	const at = (time: number) => ((time - low) / (high - low)) * 100;
	const ticks: Axis["ticks"] = [];
	for (let t = Math.ceil(low / step) * step; t < high; t += step) {
		// Days apart, the time of day says nothing about where a label is.
		const name = step < 24 * 60 * MINUTE ? formatTime : formatWeekday;
		ticks.push({ label: name(new Date(t)), at: at(t) });
	}
	return {
		ticks,
		bar: (s) => ({ at: at(from(s)), length: at(to(s)) - at(from(s)) }),
	};
};

export const overlapGroups = (saved: Session[]): Session[][] => {
	const groups: Session[][] = [];
	let end = 0;
	for (const s of saved.toSorted(
		(a, b) => from(a) - from(b) || to(a) - to(b),
	)) {
		const last = groups.at(-1);
		if (last && from(s) < end) last.push(s);
		else groups.push([s]);
		end = Math.max(end, to(s));
	}
	return groups;
};

const overlappingPairs = (saved: Session[]): [Session, Session][] =>
	saved.flatMap((a, i) =>
		saved
			.slice(i + 1)
			.filter((b) => sharedMinutes(a, b) > 0)
			.map((b): [Session, Session] => [a, b]),
	);

export const countOverlapPairs = (saved: Session[]): number =>
	overlappingPairs(saved).length;

// From this many overlapping sessions on, the warnings take their short form.
export const MANY = 4;

export const mostAtOnce = (sessions: Session[]): number =>
	Math.max(
		0,
		...sessions.map(
			(s) =>
				sessions.filter((o) => from(o) <= from(s) && to(o) > from(s)).length,
		),
	);

export const toUnsave = (keep: Session, saved: Session[]): Session[] =>
	overlapsWith(keep, saved);

export const savedSummary = (saved: Session[]): string => {
	const most = mostAtOnce(saved);
	const pairs = countOverlapPairs(saved);
	const sessions = `${saved.length} ${saved.length === 1 ? "session" : "sessions"}`;
	if (most > 2) return `${sessions}, up to ${most} at once`;
	if (pairs === 0) return `${sessions}, no overlaps`;
	return `${sessions}, ${pairs} ${pairs === 1 ? "overlap" : "overlaps"}`;
};

export const overlapZones = (
	saved: Session[],
): {
	start: Date;
	minutes: number;
	atOnce: number;
	sessions: Session[];
}[] =>
	mergeSpans(overlappingPairs(saved).map(([a, b]) => sharedSpan(a, b))).map(
		([start, end]) => {
			const sessions = saved.filter((s) => from(s) < end && to(s) > start);
			return {
				start: new Date(start),
				minutes: (end - start) / MINUTE,
				atOnce: mostAtOnce(sessions),
				sessions,
			};
		},
	);
