import { formatTime, TIME_ZONE } from "./time";
import type { DataProblem } from "./types";

export type EmptyFix =
	| "widen-filters"
	| "search-every-field"
	| "show-all"
	| "show-finished"
	| "go-to-day"
	| "main-halls"
	| "show-list";

export interface EmptyState {
	head: string;
	text: string;
	action: string;
	fix: EmptyFix;
}

export interface EmptyInput {
	grid: boolean;
	day: number;
	phase: "empty" | "ahead" | "running" | "over";
	text: string;
	savedOnly: boolean;
	visible: number;
	hiddenByFilters: number;
	foundElsewhere: number;
	gridHeight: number;
	gridMatches: number;
	listAddsFinished: boolean;
	cardGroups: number | null;
	roomsChosen: boolean;
	otherDay: number | null;
}

export const LOADING_TEXT = "Loading sessions";
export const SKIPPED_TITLE = "Sessions that could not be read";
export const SKIPPED_INTRO =
	"The schedule lists these entries, but this app cannot show them.";

const calendarDay = new Intl.DateTimeFormat("en-GB", {
	dateStyle: "short",
	timeZone: TIME_ZONE,
});
const dayAndMonth = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: TIME_ZONE,
});

const nothing = (text: string, action: string, fix: EmptyFix): EmptyState => ({
	head: "Nothing here",
	text,
	action,
	fix,
});

export const emptyState = (input: EmptyInput): EmptyState | null => {
	const { grid, day, visible, gridHeight, gridMatches, cardGroups } = input;
	const { hiddenByFilters, foundElsewhere, otherDay } = input;
	const showList = input.listAddsFinished
		? "Show the list with finished sessions"
		: "Show the list";
	if ((cardGroups ?? (grid ? gridMatches : visible)) > 0) return null;
	if (input.phase === "empty" && otherDay !== null)
		return nothing(
			`The schedule has no sessions on Day ${day}.`,
			`Go to Day ${otherDay}`,
			"go-to-day",
		);
	if ((grid || cardGroups !== null) && gridHeight === 0)
		return input.roomsChosen
			? nothing(
					`None of the rooms you chose has a session on Day ${day}.`,
					"Show the main halls",
					"main-halls",
				)
			: nothing(
					`The main halls have no sessions on Day ${day}.`,
					showList,
					"show-list",
				);
	const finishedElsewhere =
		cardGroups !== null &&
		input.phase === "over" &&
		input.listAddsFinished &&
		gridMatches === 0;
	if (visible > 0 || finishedElsewhere)
		return nothing(
			"None of the sessions that match is in the main halls.",
			showList,
			"show-list",
		);
	if (hiddenByFilters > 0)
		return nothing(
			`${hiddenByFilters} ${hiddenByFilters === 1 ? "match is" : "matches are"} hidden by your filters.`,
			"Show them",
			"widen-filters",
		);
	if (foundElsewhere > 0)
		return nothing(
			`Nothing in the fields you search, but ${foundElsewhere} ${foundElsewhere === 1 ? "session matches" : "sessions match"} in another field.`,
			"Search every field",
			"search-every-field",
		);
	const text = input.text.trim();
	if (text)
		return nothing(
			`No session on Day ${day} matches “${text}”.`,
			"Show all sessions",
			"show-all",
		);
	if (input.savedOnly)
		return nothing(
			`You have not saved any sessions on Day ${day} yet.`,
			"Show all sessions",
			"show-all",
		);
	if (input.listAddsFinished)
		return input.phase === "over"
			? {
					head: `Day ${day} is over`,
					text: "All of its sessions have finished.",
					action: "Show finished sessions",
					fix: "show-finished",
				}
			: nothing(
					"Every session that matches has finished.",
					"Show finished sessions",
					"show-finished",
				);
	return nothing(
		"Your filters hide every session.",
		"Show all sessions",
		"show-all",
	);
};

export const hiddenNotice = (hidden: number): string =>
	`${hidden} ${hidden === 1 ? "more match is" : "more matches are"} hidden by your filters.`;

export const formatDataTime = (at: Date, now: Date): string =>
	calendarDay.format(at) === calendarDay.format(now)
		? formatTime(at)
		: `${dayAndMonth.format(at)}, ${formatTime(at)}`;

const NO_ANSWER = {
	text: "The schedule server did not answer. Try again in a minute.",
	action: "Try again",
};

const FAILURES: Record<DataProblem, { text: string; action: string }> = {
	offline: {
		text: "You are offline. Connect and try again.",
		action: "Try again",
	},
	challenged: {
		text: "This page has to be reloaded before it can fetch the schedule.",
		action: "Reload",
	},
	failed: NO_ANSWER,
	invalid: NO_ANSWER,
};

export const failedState = (
	problem: DataProblem,
): { head: string; text: string; action: string } => ({
	head: "Sessions could not be loaded",
	...FAILURES[problem],
});

export const staleNotice = (
	problem: DataProblem,
	dataAt: Date,
	now: Date,
): { text: string; action: string } => ({
	text: `${problem === "offline" ? "You are offline" : "The schedule could not be refreshed"}. Showing data from ${formatDataTime(dataAt, now)}.`,
	action: problem === "challenged" ? "Reload" : "Try again",
});

export const partialNotice = (
	skipped: number,
): { text: string; action: string } => ({
	text: `${skipped} ${skipped === 1 ? "session could not be read and is" : "sessions could not be read and are"} missing.`,
	action: "Show which",
});

export const footerParts = (
	total: number,
	dataAt: Date | null,
	now: Date,
	stale: boolean,
	skipped: number,
): { count: string; time: string; skipped: string } => ({
	count: `${total.toLocaleString("en-GB")} ${total === 1 ? "session" : "sessions"}`,
	time: dataAt
		? `data from ${formatDataTime(dataAt, now)}${stale ? ", not refreshed" : ""}`
		: "",
	skipped: skipped ? `${skipped} could not be read` : "",
});
