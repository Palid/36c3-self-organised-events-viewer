import { describe, expect, it } from "bun:test";
import {
	type EmptyFix,
	type EmptyInput,
	emptyState,
	failedState,
	footerParts,
	formatDataTime,
	hiddenNotice,
	LOADING_TEXT,
	partialNotice,
	SKIPPED_INTRO,
	SKIPPED_TITLE,
	staleNotice,
} from "./messages";
import type { DataProblem } from "./types";

const at = (time: string) => new Date(`2026-12-27T${time}:00+01:00`);
const now = at("12:05");
const dataAt = at("11:40");

const nothingVisible: EmptyInput = {
	grid: false,
	day: 2,
	phase: "running",
	text: "",
	savedOnly: false,
	visible: 0,
	hiddenByFilters: 0,
	foundElsewhere: 0,
	gridHeight: 0,
	gridMatches: 0,
	listAddsFinished: false,
	cardGroups: null,
	roomsChosen: false,
	otherDay: 3,
};
const empty = (over: Partial<EmptyInput> = {}) =>
	emptyState({ ...nothingVisible, ...over });
const nothing = (text: string, action: string, fix: EmptyFix) => ({
	head: "Nothing here",
	text,
	action,
	fix,
});
const noneInChosenRooms = nothing(
	"None of the rooms you chose has a session on Day 2.",
	"Show the main halls",
	"main-halls",
);
const noneInMainHalls = nothing(
	"The main halls have no sessions on Day 2.",
	"Show the list",
	"show-list",
);
const noMatchInMainHalls = nothing(
	"None of the sessions that match is in the main halls.",
	"Show the list",
	"show-list",
);
const hidesEverything = nothing(
	"Your filters hide every session.",
	"Show all sessions",
	"show-all",
);

describe("emptyState", () => {
	it("says nothing while the list has sessions", () => {
		expect(empty({ visible: 1 })).toBeNull();
		expect(empty({ visible: 1, gridHeight: 0 })).toBeNull();
		expect(empty({ gridHeight: 100 })).not.toBeNull();
	});

	it("says nothing while a block in the grid matches", () => {
		const grid = { grid: true, gridHeight: 100 };
		expect(empty({ ...grid, gridMatches: 1 })).toBeNull();
		expect(empty({ ...grid, gridMatches: 1, visible: 5 })).toBeNull();
		expect(empty({ ...grid, visible: 5 })).not.toBeNull();
	});

	it("explains a grid without any match like the list", () => {
		const grid = { grid: true, gridHeight: 100 };
		expect(empty({ ...grid, visible: 1, savedOnly: true })).toEqual(
			noMatchInMainHalls,
		);
		expect(empty({ ...grid, hiddenByFilters: 1 })?.fix).toBe("widen-filters");
		expect(empty({ ...grid, foundElsewhere: 1 })?.fix).toBe(
			"search-every-field",
		);
		expect(empty({ ...grid, text: "owl" })?.text).toBe(
			"No session on Day 2 matches “owl”.",
		);
		expect(empty({ ...grid, savedOnly: true })?.text).toBe(
			"You have not saved any sessions on Day 2 yet.",
		);
		expect(empty(grid)).toEqual(hidesEverything);
	});

	it("does not offer finished sessions above a grid that shows them", () => {
		expect(empty({ grid: true, gridHeight: 100, phase: "over" })).toEqual(
			hidesEverything,
		);
	});

	it("offers another day first when the day has no sessions", () => {
		const expected = nothing(
			"The schedule has no sessions on Day 2.",
			"Go to Day 3",
			"go-to-day",
		);
		expect(empty({ phase: "empty" })).toEqual(expected);
		expect(
			empty({
				phase: "empty",
				grid: true,
				roomsChosen: true,
				hiddenByFilters: 1,
			}),
		).toEqual(expected);
		expect(empty({ phase: "empty", otherDay: null })).toEqual(hidesEverything);
		expect(empty({ phase: "running" })).toEqual(hidesEverything);
	});

	it("offers the main halls or the list for an empty grid", () => {
		const grid = { grid: true, hiddenByFilters: 1, text: "x" };
		expect(empty({ ...grid, roomsChosen: true })).toEqual(noneInChosenRooms);
		expect(empty(grid)).toEqual(noneInMainHalls);
		expect(empty({ roomsChosen: true })).toEqual(hidesEverything);
	});

	it("says when the list will also show finished sessions", () => {
		const grid = { grid: true, listAddsFinished: true };
		const action = "Show the list with finished sessions";
		expect(empty(grid)).toEqual({ ...noneInMainHalls, action });
		expect(empty({ ...grid, gridHeight: 100, visible: 1 })).toEqual({
			...noMatchInMainHalls,
			action,
		});
	});

	it("says nothing while the phone's Fahrplan has cards", () => {
		expect(empty({ cardGroups: 1, visible: 1, gridHeight: 100 })).toBeNull();
	});

	it("offers the list when every match is outside the main halls", () => {
		const cards = { cardGroups: 0, visible: 1, gridHeight: 1 };
		expect(empty(cards)).toEqual(noMatchInMainHalls);
		expect(empty({ ...cards, text: "x", hiddenByFilters: 1 })).toEqual(
			noMatchInMainHalls,
		);
	});

	it("offers the same when the rooms have no session all day", () => {
		const cards = { cardGroups: 0, hiddenByFilters: 1, text: "x" };
		expect(empty({ ...cards, roomsChosen: true })).toEqual(noneInChosenRooms);
		expect(empty(cards)).toEqual(noneInMainHalls);
		expect(empty({ ...cards, visible: 1 })).toEqual(noneInMainHalls);
	});

	it("explains a phone's Fahrplan without any match like the list", () => {
		const cards = { cardGroups: 0, gridHeight: 100 };
		expect(empty(cards)).toEqual(hidesEverything);
		expect(empty({ ...cards, hiddenByFilters: 1 })?.fix).toBe("widen-filters");
		expect(empty({ ...cards, phase: "empty" })?.fix).toBe("go-to-day");
	});

	it("counts the matches that the filters hide", () => {
		const show = (hiddenByFilters: number) =>
			empty({ hiddenByFilters, foundElsewhere: 2, text: "x" });
		expect(show(1)).toEqual(
			nothing(
				"1 match is hidden by your filters.",
				"Show them",
				"widen-filters",
			),
		);
		expect(show(3)?.text).toBe("3 matches are hidden by your filters.");
	});

	it("counts the sessions that match in another field", () => {
		const show = (foundElsewhere: number) =>
			empty({ foundElsewhere, text: "x", savedOnly: true });
		expect(show(1)).toEqual(
			nothing(
				"Nothing in the fields you search, but 1 session matches in another field.",
				"Search every field",
				"search-every-field",
			),
		);
		expect(show(3)?.text).toBe(
			"Nothing in the fields you search, but 3 sessions match in another field.",
		);
	});

	it("quotes a search that matches nothing", () => {
		expect(empty({ text: " owl  box ", savedOnly: true })).toEqual(
			nothing(
				"No session on Day 2 matches “owl  box”.",
				"Show all sessions",
				"show-all",
			),
		);
		expect(empty({ text: "  " })).toEqual(hidesEverything);
	});

	it("says that nothing is saved on the day", () => {
		expect(empty({ savedOnly: true, phase: "over" })).toEqual(
			nothing(
				"You have not saved any sessions on Day 2 yet.",
				"Show all sessions",
				"show-all",
			),
		);
	});

	it("offers finished sessions once the day is over", () => {
		expect(empty({ phase: "over", listAddsFinished: true })).toEqual({
			head: "Day 2 is over",
			text: "All of its sessions have finished.",
			action: "Show finished sessions",
			fix: "show-finished",
		});
		expect(empty({ phase: "ahead" })).toEqual(hidesEverything);
	});

	it("says at once when the filters also hide every finished session", () => {
		expect(empty({ phase: "over" })).toEqual(hidesEverything);
		expect(empty({ phase: "over", cardGroups: 0, gridHeight: 100 })).toEqual(
			hidesEverything,
		);
	});

	it("shows a session after every 'Show finished sessions' in a list", () => {
		const phases = ["empty", "ahead", "running", "over"] as const;
		const cases = phases.flatMap((phase) =>
			[true, false].flatMap((listAddsFinished) =>
				[
					{},
					{ text: "owl" },
					{ savedOnly: true },
					{ hiddenByFilters: 1 },
					{ foundElsewhere: 1 },
					{ roomsChosen: true },
					{ otherDay: null },
				].map((over) => ({ phase, listAddsFinished, ...over })),
			),
		);
		const offered = cases.filter(
			(input) => empty(input)?.action === "Show finished sessions",
		);
		expect(offered).not.toBeEmpty();
		for (const input of offered) {
			const visible = input.listAddsFinished ? 1 : 0;
			expect(empty({ ...input, listAddsFinished: false, visible })).toBeNull();
		}
	});

	it("offers finished sessions when no other session passes the filters", () => {
		const finished = { listAddsFinished: true };
		const expected = nothing(
			"Every session that matches has finished.",
			"Show finished sessions",
			"show-finished",
		);
		expect(empty(finished)).toEqual(expected);
		expect(
			empty({ ...finished, cardGroups: 0, gridHeight: 100, gridMatches: 1 }),
		).toEqual(expected);
		expect(empty({ ...finished, phase: "over" })?.head).toBe("Day 2 is over");
	});

	it("names the main halls when every finished match is outside them", () => {
		const cards = { cardGroups: 0, gridHeight: 100, listAddsFinished: true };
		for (const phase of ["running", "over"] as const) {
			expect(empty({ ...cards, phase })).toEqual({
				...noMatchInMainHalls,
				action: "Show the list with finished sessions",
			});
		}
		expect(empty({ ...cards, phase: "over", gridMatches: 1 })?.head).toBe(
			"Day 2 is over",
		);
		expect(empty({ ...cards, phase: "over", listAddsFinished: false })).toEqual(
			hidesEverything,
		);
	});

	it("shows a session after one press on a day that runs or is over", () => {
		const cards = { cardGroups: 0, gridHeight: 100 };
		const cases: Partial<EmptyInput>[] = [
			{ listAddsFinished: true },
			{ ...cards, listAddsFinished: true },
			{ ...cards, listAddsFinished: true, gridMatches: 1 },
			{ ...cards, visible: 1 },
			{ cardGroups: 0, visible: 1 },
			{ cardGroups: 0, listAddsFinished: true },
			{ grid: true, gridHeight: 100, visible: 1 },
			{ grid: true, gridHeight: 100, visible: 1, listAddsFinished: true },
			{ grid: true, visible: 1, listAddsFinished: true },
		];
		const phases = ["running", "over"] as const;
		for (const one of phases.flatMap((phase) =>
			cases.map((over) => ({ phase, ...over })),
		)) {
			const input: EmptyInput = { ...nothingVisible, ...one };
			const fix = emptyState(input)?.fix as EmptyFix;
			expect(["show-finished", "show-list"]).toContain(fix);
			const inCards = fix === "show-finished" && input.cardGroups !== null;
			expect(
				emptyState({
					...input,
					grid: false,
					listAddsFinished: false,
					visible: input.visible + Number(input.listAddsFinished),
					cardGroups: inCards ? input.gridMatches : null,
				}),
			).toBeNull();
		}
	});

	it("does not deny a finished match of a search", () => {
		const search = { text: "owl" };
		expect(empty({ ...search, visible: 1 })).toBeNull();
		expect(empty({ ...search, hiddenByFilters: 1 })?.text).toBe(
			"1 match is hidden by your filters.",
		);
	});
});

describe("hiddenNotice", () => {
	it("counts one and many", () => {
		expect(hiddenNotice(1)).toBe("1 more match is hidden by your filters.");
		expect(hiddenNotice(3)).toBe("3 more matches are hidden by your filters.");
	});
});

describe("formatDataTime", () => {
	it("gives only the time on the same day in Hamburg", () => {
		expect(formatDataTime(dataAt, now)).toBe("11:40");
		expect(formatDataTime(at("00:30"), at("23:30"))).toBe("00:30");
	});

	it("adds the date from another day", () => {
		expect(formatDataTime(at("23:50"), new Date("2026-12-27T23:10:00Z"))).toBe(
			"27 Dec, 23:50",
		);
		expect(formatDataTime(new Date("2026-12-27T23:30:00Z"), now)).toBe(
			"28 Dec, 00:30",
		);
		expect(formatDataTime(new Date("2025-12-27T11:40:00+01:00"), now)).toBe(
			"27 Dec, 11:40",
		);
	});
});

describe("failedState", () => {
	it("says what happened and what to do", () => {
		const state = (problem: DataProblem) => failedState(problem);
		const head = "Sessions could not be loaded";
		const noAnswer = {
			head,
			text: "The schedule server did not answer. Try again in a minute.",
			action: "Try again",
		};
		expect(state("offline")).toEqual({
			head,
			text: "You are offline. Connect and try again.",
			action: "Try again",
		});
		expect(state("challenged")).toEqual({
			head,
			text: "This page has to be reloaded before it can fetch the schedule.",
			action: "Reload",
		});
		expect(state("failed")).toEqual(noAnswer);
		expect(state("invalid")).toEqual(noAnswer);
	});
});

describe("staleNotice", () => {
	it("says how old the data on screen is", () => {
		const notice = (problem: DataProblem) => staleNotice(problem, dataAt, now);
		const notRefreshed = {
			text: "The schedule could not be refreshed. Showing data from 11:40.",
			action: "Try again",
		};
		expect(notice("offline")).toEqual({
			text: "You are offline. Showing data from 11:40.",
			action: "Try again",
		});
		expect(notice("challenged")).toEqual({
			...notRefreshed,
			action: "Reload",
		});
		expect(notice("failed")).toEqual(notRefreshed);
		expect(notice("invalid")).toEqual(notRefreshed);
	});
});

describe("partialNotice", () => {
	it("counts the missing sessions", () => {
		expect(partialNotice(1)).toEqual({
			text: "1 session could not be read and is missing.",
			action: "Show which",
		});
		expect(partialNotice(3).text).toBe(
			"3 sessions could not be read and are missing.",
		);
	});
});

describe("footerParts", () => {
	it("counts the sessions and dates the data", () => {
		expect(footerParts(1281, at("12:03"), now, false, 0)).toEqual({
			count: "1,281 sessions",
			time: "data from 12:03",
			skipped: "",
		});
		expect(footerParts(1, dataAt, now, true, 3)).toEqual({
			count: "1 session",
			time: "data from 11:40, not refreshed",
			skipped: "3 could not be read",
		});
	});

	it("leaves the time out without data", () => {
		expect(footerParts(0, null, now, true, 0)).toEqual({
			count: "0 sessions",
			time: "",
			skipped: "",
		});
	});
});

describe("fixed wording", () => {
	it("names the loading screen and the list of skipped entries", () => {
		expect([LOADING_TEXT, SKIPPED_TITLE, SKIPPED_INTRO]).toEqual([
			"Loading sessions",
			"Sessions that could not be read",
			"The schedule lists these entries, but this app cannot show them.",
		]);
	});
});
