import { formatTime, TIME_ZONE } from "./time";
import type { DataProblem } from "./types";

export type EmptyStep =
	| "widen-filters"
	| "search-every-field"
	| "show-all"
	| "show-finished"
	| "go-to-day"
	| "main-halls"
	| "show-list";

export type EmptyFix = readonly EmptyStep[];

// What the screen shows after a fix: sessions, or sessions only once the finished ones are shown too, or none.
export type Outcome = "sessions" | "finished" | null;

interface Offer {
	action: string;
	fix: EmptyFix;
}

export interface EmptyState extends Offer {
	head: string;
	text: string;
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
	matchesWithFinished: boolean;
	cardGroups: number | null;
	roomsChosen: boolean;
	otherDay: number | null;
	outcome: (fix: EmptyFix) => Outcome;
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

export const emptyState = (input: EmptyInput): EmptyState | null => {
	const { grid, day, visible, gridHeight, gridMatches, cardGroups } = input;
	const { hiddenByFilters, foundElsewhere, otherDay, outcome } = input;
	if ((cardGroups ?? (grid ? gridMatches : visible)) > 0) return null;

	const offer = (action: string, ...fix: EmptyStep[]): Offer => ({
		action,
		fix,
	});
	const offerAlsoFinished = (action: string, ...fix: EmptyStep[]): Offer =>
		offer(
			outcome(fix) === "finished" ? `${action} with finished sessions` : action,
			...fix,
		);
	// The first offer changes the least. A later one takes its place only when that one would lead to another empty screen.
	const nothing = (text: string, first: Offer, ...others: Offer[]) => ({
		head: "Nothing here",
		text,
		...([first, ...others].find(({ fix }) => outcome(fix)) ?? first),
	});
	const showList = offerAlsoFinished("Show the list", "show-list");
	const listOfAll = offer(
		"Show the list with all sessions",
		"show-list",
		"show-all",
	);
	const showAll = [offer("Show all sessions", "show-all"), listOfAll] as const;
	if (input.phase === "empty" && otherDay !== null) {
		const go = `Go to Day ${otherDay}`;
		const list = `Show the list on Day ${otherDay}`;
		return nothing(
			`The schedule has no sessions on Day ${day}.`,
			offerAlsoFinished(go, "go-to-day"),
			offerAlsoFinished(list, "go-to-day", "show-list"),
			offer(`${go} with all sessions`, "go-to-day", "show-all"),
			offer(`${list} with all sessions`, "go-to-day", "show-list", "show-all"),
		);
	}
	if ((grid || cardGroups !== null) && gridHeight === 0)
		return input.roomsChosen
			? nothing(
					`None of the rooms you chose has a session on Day ${day}.`,
					offer("Show the main halls", "main-halls"),
					offer(
						"Show the main halls with all sessions",
						"main-halls",
						"show-all",
					),
					listOfAll,
				)
			: nothing(
					`The main halls have no sessions on Day ${day}.`,
					showList,
					listOfAll,
				);
	const finishedElsewhere =
		cardGroups !== null && input.matchesWithFinished && gridMatches === 0;
	if (visible > 0 || finishedElsewhere)
		return nothing(
			"None of the sessions that match is in the main halls.",
			showList,
		);
	if (hiddenByFilters > 0)
		return nothing(
			`${hiddenByFilters} ${hiddenByFilters === 1 ? "match is" : "matches are"} hidden by your filters.`,
			offer("Show them", "widen-filters"),
			offer("Show them in the list", "show-list", "widen-filters"),
		);
	if (foundElsewhere > 0) {
		const search = "Search every field";
		return nothing(
			`Nothing in the fields you search, but ${foundElsewhere} ${foundElsewhere === 1 ? "session matches" : "sessions match"} in another field.`,
			offer(search, "search-every-field"),
			offer(`${search} in the list`, "search-every-field", "show-list"),
			offer(`${search} and show them`, "search-every-field", "widen-filters"),
			offer(
				`${search} and show them in the list`,
				"search-every-field",
				"show-list",
				"widen-filters",
			),
		);
	}
	const text = input.text.trim();
	if (text)
		return nothing(`No session on Day ${day} matches “${text}”.`, ...showAll);
	if (input.savedOnly)
		return nothing(
			`You have not saved any sessions on Day ${day} yet.`,
			...showAll,
		);
	if (input.matchesWithFinished) {
		const showFinished = offer("Show finished sessions", "show-finished");
		return input.phase === "over"
			? {
					head: `Day ${day} is over`,
					text: "All of its sessions have finished.",
					...showFinished,
				}
			: nothing("Every session that matches has finished.", showFinished);
	}
	return nothing("Your filters hide every session.", ...showAll);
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
