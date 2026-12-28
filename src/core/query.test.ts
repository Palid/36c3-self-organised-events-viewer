import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import { availableFields, DEFAULT_FIELDS } from "./fields";
import {
	BY_TIME,
	cardLine,
	clearFilter,
	DEFAULT_FILTERS,
	facetOptions,
	groupForList,
	groupForTable,
	inLanguageGroup,
	matchesSearch,
	NO_FILTERS,
	nextInRoom,
	nextSort,
	overlapsWith,
	passesFilters,
	type Query,
	runQuery,
	sortSessions,
	widenFilters,
} from "./query";
import { formatTime, statusOf } from "./time";
import type { Payload, Session } from "./types";
import { reviveSchedule } from "./wire";

const { sessions, tracks } = reviveSchedule(sample as Payload);
const at = (time: string) => new Date(`2026-12-27T${time}:00+01:00`);
const now = at("12:05");
const get = (title: string): Session => {
	const found = sessions.find((s) => s.title.startsWith(title));
	if (!found) throw new Error(`No sample session starts with ${title}`);
	return found;
};
const bare: Session = {
	id: "bare",
	title: "Bare",
	start: at("12:00"),
	minutes: 30,
	day: 1,
	room: "x",
	type: "sos",
	languages: ["en"],
	speakers: [],
	recorded: null,
	interpretations: [],
	format: "Other",
	url: "https://example.org/bare",
};
const make = (id: string, over: Partial<Session> = {}): Session => ({
	...bare,
	id,
	...over,
});
const ids = (list: Session[]) => list.map((s) => s.id);
const query = (over: Partial<Query> = {}) =>
	runQuery({
		sessions,
		now,
		text: "",
		searchFields: DEFAULT_FIELDS.search,
		allFields: availableFields(sessions).map((f) => f.key),
		filters: DEFAULT_FILTERS,
		...over,
	});

describe("runQuery", () => {
	it("starts with German off and finished sessions hidden", () => {
		const { visible, hiddenByFilters, foundElsewhere } = query();
		expect(visible).toHaveLength(45);
		expect(visible).not.toContain(get("Bikesharing"));
		expect(visible).not.toContain(get("Science fiction brunch"));
		// German and English
		expect(visible).toContain(get("Frikadellendiplom"));
		// No language counts as Other.
		expect(visible).toContain(get("Opening Jam"));
		expect([hiddenByFilters, foundElsewhere]).toEqual([0, 0]);
	});

	it("shows finished sessions when asked", () => {
		const filters = { ...DEFAULT_FILTERS, showFinished: true };
		expect(query({ filters }).visible).toContain(get("Science fiction brunch"));
	});

	it("hides nothing but finished sessions without filters", () => {
		expect(query({ filters: NO_FILTERS }).visible).toEqual(
			sessions.filter((s) => statusOf(s, now) !== "over"),
		);
	});

	it("looks only in the chosen fields, and says when another field would match", () => {
		expect(query({ text: "schrems" }).visible).toEqual([get("The big lobby")]);
		const narrow = query({ text: "schrems", searchFields: ["title"] });
		expect(narrow.visible).toHaveLength(0);
		expect(narrow.foundElsewhere).toBe(1);
	});

	it("looks elsewhere only in the fields it is given", () => {
		const narrow = { text: "schrems", searchFields: ["title"] };
		expect(query({ ...narrow, allFields: ["title"] }).foundElsewhere).toBe(0);
	});

	it("finds finished sessions, and counts matches the filters hide", () => {
		expect(query({ text: "brunch" }).visible).toEqual([
			get("Science fiction brunch"),
		]);
		const german = query({ text: "birdgpt" });
		expect(german.visible).toHaveLength(0);
		expect(german.hiddenByFilters).toBe(1);
		expect(german.foundElsewhere).toBe(0);
	});

	it("matches words that sit in different fields", () => {
		expect(query({ text: "best signal" }).visible).toEqual([get("They Can")]);
	});

	it("treats blank text as no search", () => {
		expect(query({ text: "  " })).toEqual(query());
	});

	it("shows only saved sessions, finished ones included", () => {
		const saved = [
			get("Science fiction brunch"),
			get("Notes from"),
			get("Bikesharing"),
		];
		const result = query({ savedOnly: new Set(ids(saved)) });
		expect(result.visible).toHaveLength(2);
		expect(result.hiddenByFilters).toBe(1);
		expect(query({ savedOnly: new Set() }).visible).toEqual([]);
	});
});

describe("search", () => {
	it("matches all words in any order across fields", () => {
		const s = make("s", { title: "Best effort", room: "Signal tent" });
		expect(matchesSearch(s, " SIGNAL  best ", ["title", "room"])).toBe(true);
		expect(matchesSearch(s, "signal worst", ["title", "room"])).toBe(false);
		expect(matchesSearch(s, "effortsignal", ["title", "room"])).toBe(false);
		expect(matchesSearch(s, "", [])).toBe(true);
	});
});

describe("filters", () => {
	it("counts a session for each of its languages", () => {
		const groups = (languages: string[]) =>
			(["en", "de", "other"] as const).filter((group) =>
				inLanguageGroup(make("s", { languages }), group),
			);
		expect(groups(["en", "de"])).toEqual(["en", "de"]);
		expect(groups(["en", "nl"])).toEqual(["en", "other"]);
		expect(groups([])).toEqual(["other"]);
	});

	it("leaves out a type that is switched off", () => {
		const filters = {
			...NO_FILTERS,
			types: { ...NO_FILTERS.types, sos: false },
		};
		expect(passesFilters(bare, filters)).toBe(false);
		expect(passesFilters(make("s", { type: "other" }), filters)).toBe(true);
	});

	it("combines values within a filter and across filters", () => {
		const facets = { track: ["Hardware", "Science"], room: ["fork"], host: [] };
		const passing = sessions.filter((s) =>
			passesFilters(s, { ...NO_FILTERS, facets }),
		);
		expect(passing).toEqual(
			sessions.filter(
				(s) =>
					s.room === "fork" &&
					(s.track === "Hardware" || s.track === "Science"),
			),
		);
		expect(passing.length).toBeGreaterThan(0);
	});

	it("needs only one of the session's values to be chosen", () => {
		const filters = { ...NO_FILTERS, facets: { speakers: ["Anna"] } };
		const passes = (speakers: string[]) =>
			passesFilters(make("s", { speakers }), filters);
		expect(passes(["Zoe", "Anna"])).toBe(true);
		expect(passes(["Zoe"])).toBe(false);
	});

	it("matches nothing for a value of a field that has no values", () => {
		const filters = { ...NO_FILTERS, facets: { title: ["Bare"] } };
		expect(passesFilters(bare, filters)).toBe(false);
	});

	it("clears one filter", () => {
		const filters = {
			languages: { en: true, de: false, other: false },
			types: { official: true, assembly: false, sos: true, other: true },
			facets: { track: ["Hardware"], room: ["fork"] },
			showFinished: true,
		};
		expect(clearFilter(filters, "room")).toEqual({
			...filters,
			facets: { track: ["Hardware"], room: [] },
		});
		expect(clearFilter(filters, "language")).toEqual({
			...filters,
			languages: { en: true, de: true, other: true },
		});
		expect(clearFilter(filters, "type")).toEqual({
			...filters,
			types: { official: true, assembly: true, sos: true, other: true },
		});
	});

	it("widens every filter but keeps the choice about finished sessions", () => {
		const narrow = {
			languages: { en: false, de: false, other: true },
			types: { official: true, assembly: false, sos: false, other: false },
			facets: { room: ["fork"] },
		};
		for (const showFinished of [true, false]) {
			expect(widenFilters({ ...narrow, showFinished })).toEqual({
				...NO_FILTERS,
				showFinished,
			});
		}
	});
});

describe("facetOptions", () => {
	const context = { tracks };
	const valuesOf = (list: Session[], key: string, chosen: string[] = []) =>
		facetOptions(list, key, context, chosen).map((o) => o.value);

	it("keeps a fixed order and leaves out values that do not occur", () => {
		expect(valuesOf(sessions, "duration")).toEqual([
			"Up to 30 min",
			"31 to 60 min",
			"61 min to 2 h",
			"Over 2 h",
		]);
		expect(valuesOf([bare], "duration")).toEqual(["Up to 30 min"]);
	});

	it("keeps chosen values that no longer occur, with a count of 0", () => {
		expect(facetOptions([bare], "duration", context, ["Over 2 h"])).toEqual([
			{ value: "Up to 30 min", label: "Up to 30 min", count: 1, swatch: "" },
			{ value: "Over 2 h", label: "Over 2 h", count: 0, swatch: "" },
		]);
		expect(facetOptions([bare], "room", context, ["fork", "x"])).toEqual([
			{ value: "fork", label: "fork", count: 0, swatch: "" },
			{ value: "x", label: "x", count: 1, swatch: "" },
		]);
	});

	it("uses the order, the colour and the label of the field", () => {
		const list = [
			make("a", { track: "Science", languages: ["nl", "de"] }),
			make("b", { track: "Hardware", languages: ["de"] }),
			make("c", { track: "Science", languages: [] }),
		];
		expect(facetOptions(list, "track", context, [])).toEqual([
			{
				value: "Hardware",
				label: "Hardware",
				count: 1,
				swatch: "track-hardware",
			},
			{
				value: "Science",
				label: "Science",
				count: 2,
				swatch: "track-science",
			},
		]);
		expect(facetOptions(list, "language", context, [])).toEqual([
			{ value: "de", label: "German", count: 2, swatch: "" },
			{ value: "nl", label: "Dutch", count: 1, swatch: "" },
		]);
	});

	it("sorts by name when the field has no order", () => {
		const list = [make("a", { speakers: ["zoe", "Émile", "Anna"] })];
		expect(valuesOf(list, "speakers")).toEqual(["Anna", "Émile", "zoe"]);
	});

	it("has no options for free text", () => {
		expect(facetOptions(sessions, "title", context, ["Bare"])).toHaveLength(0);
	});
});

describe("sorting", () => {
	it("flips the direction of the same column and starts another ascending", () => {
		const down = nextSort(BY_TIME, "date");
		expect(down).toEqual({ key: "date", direction: -1 });
		expect(nextSort(down, "date")).toEqual(BY_TIME);
		expect(nextSort(down, "room")).toEqual({ key: "room", direction: 1 });
		expect(nextSort(BY_TIME, "room")).toEqual({ key: "room", direction: 1 });
	});

	it("keeps empty values last in both directions and settles ties by start", () => {
		const list = [
			make("none", { start: at("09:00") }),
			make("b late", { host: "B", start: at("11:00") }),
			make("b early", { host: "b", start: at("10:00") }),
			make("a", { host: "A" }),
		];
		for (const input of [list, list.toReversed()]) {
			const sorted = (direction: 1 | -1) =>
				ids(sortSessions(input, { key: "host", direction }));
			expect(sorted(1)).toEqual(["a", "b early", "b late", "none"]);
			expect(sorted(-1)).toEqual(["b early", "b late", "a", "none"]);
		}
	});

	it("sorts lengths as numbers and leaves the list it got alone", () => {
		const list = [
			make("long", { minutes: 100 }),
			make("short", { minutes: 9 }),
			make("middle", { minutes: 20 }),
		];
		expect(ids(sortSessions(list, { key: "duration", direction: 1 }))).toEqual([
			"short",
			"middle",
			"long",
		]);
		expect(ids(sortSessions(list, { key: "duration", direction: -1 }))).toEqual(
			["long", "middle", "short"],
		);
		expect(ids(list)).toEqual(["long", "short", "middle"]);
	});
});

describe("groupForList", () => {
	it("puts live sessions with the most time left first, day-long ones last, and folds the rest", () => {
		const { visible } = query();
		const [live, next] = groupForList(visible, now);
		expect(live?.sessions.map((s) => s.title.slice(0, 12))).toEqual([
			"Frikadellend",
			"Welcome to t",
			"Workshop for",
			"Opening Jam",
		]);
		expect(live?.more).toBe(8);
		expect([next?.heading, next?.note]).toEqual(["12:10", "in 5 min"]);
		const [all] = groupForList(visible, now, { expanded: true });
		expect(all?.sessions).toHaveLength(12);
		expect(all?.more).toBe(0);
		expect(all?.sessions.at(-1)?.title).toBe("The Dream Machine");
	});

	it("treats two hours as day-long", () => {
		const list = [
			make("two hours", { minutes: 120 }),
			make("shorter", { minutes: 119 }),
		];
		expect(ids(groupForList(list, now)[0]?.sessions ?? [])).toEqual([
			"shorter",
			"two hours",
		]);
	});

	it("does not fold a single session away", () => {
		const live = ["a", "b", "c"].map((id) => make(id));
		expect(groupForList(live, now, { first: 2 })[0]?.more).toBe(0);
		expect(groupForList(live, now, { first: 1 })[0]).toMatchObject({
			sessions: [{ id: "a" }],
			more: 2,
		});
	});

	it("makes one group per start time and puts finished sessions last", () => {
		const list = [
			make("late", { start: at("14:00") }),
			make("over 2", { start: at("10:30") }),
			make("soon 1", { start: at("12:30") }),
			make("over 1", { start: at("10:00") }),
			make("soon 2", { start: at("12:30") }),
		];
		expect(
			groupForList(list, now).map((g) => ({ ...g, sessions: ids(g.sessions) })),
		).toEqual([
			{
				id: String(at("12:30").getTime()),
				heading: "12:30",
				note: "in 25 min",
				sessions: ["soon 1", "soon 2"],
				more: 0,
			},
			{
				id: String(at("14:00").getTime()),
				heading: "14:00",
				note: "in 1 h 55 min",
				sessions: ["late"],
				more: 0,
			},
			{
				id: "over",
				heading: "Finished",
				note: "earlier today",
				sessions: ["over 1", "over 2"],
				more: 0,
			},
		]);
	});

	it("says earlier today only while the day is not over", () => {
		const list = [make("over", { start: at("10:00") })];
		const note = (dayOver: boolean) =>
			groupForList(list, now, { dayOver })[0]?.note;
		expect(note(false)).toBe("earlier today");
		expect(note(true)).toBe("");
	});

	it("shows one minute until sessions that are about to start", () => {
		const soon = make("soon", { start: new Date(now.getTime() + 20_000) });
		expect(groupForList([soon], now)[0]?.note).toBe("in 1 min");
	});

	it("names the group of live sessions", () => {
		expect(groupForList([bare], now)).toEqual([
			{
				id: "now",
				heading: "On now",
				note: "most time left first",
				sessions: [bare],
				more: 0,
			},
		]);
	});
});

describe("groupForTable", () => {
	const list = [
		make("next", { start: at("13:00"), room: "a" }),
		make("live", { room: "b" }),
		make("over", { start: at("10:00"), room: "c" }),
	];

	it("splits the table by time, leaving out empty sections", () => {
		expect(
			groupForTable(list, now).map((g) => ({
				...g,
				sessions: ids(g.sessions),
			})),
		).toEqual([
			{ id: "now", heading: "On now", note: "", sessions: ["live"], more: 0 },
			{
				id: "next",
				heading: "Coming up",
				note: "",
				sessions: ["next"],
				more: 0,
			},
			{
				id: "over",
				heading: "Finished",
				note: "",
				sessions: ["over"],
				more: 0,
			},
		]);
		expect(
			groupForTable(query().visible, now, BY_TIME).map((g) => g.heading),
		).toEqual(["On now", "Coming up"]);
	});

	it("keeps one list for other sortings", () => {
		const byRoom = { key: "room", direction: 1 } as const;
		expect(groupForTable(list, now, byRoom)).toEqual([
			{ id: "all", heading: "", note: "", sessions: list, more: 0 },
		]);
		expect(groupForTable([], now, byRoom)).toEqual([]);
	});
});

describe("details", () => {
	it("finds overpaps and what is next in the room", () => {
		const lobby = get("The big lobby");
		const saved = [
			get("Notes from"),
			get("Securing Future"),
			get("Data Silence"),
		];
		expect(overlapsWith(lobby, saved).map((s) => s.title.slice(0, 5))).toEqual([
			"Notes",
			"Secur",
		]);
		expect(nextInRoom(lobby, sessions).map((s) => formatTime(s.start))).toEqual(
			["13:25", "14:20"],
		);
	});

	it("does not count sessions that only touch, or the session itself", () => {
		const others = [
			make("late", { start: at("12:20") }),
			make("early", { start: at("11:40") }),
			make("before", { start: at("11:30") }),
			make("after", { start: at("12:30") }),
			bare,
		];
		expect(ids(overlapsWith(bare, others))).toEqual(["early", "late"]);
	});

	it("counts a saved session that has already finished", () => {
		const running = make("running", { start: at("11:50") });
		const finished = make("finished", { start: at("11:40"), minutes: 20 });
		expect(statusOf(finished, now)).toBe("over");
		expect(ids(overlapsWith(running, [finished]))).toEqual(["finished"]);
	});

	it("finds overpaps across the change of the congress day at 06:00", () => {
		const night = make("night", {
			start: new Date("2026-12-28T05:30:00+01:00"),
			minutes: 60,
		});
		const morning = make("morning", {
			start: new Date("2026-12-28T06:15:00+01:00"),
			day: 2,
			room: "y",
		});
		expect(ids(overlapsWith(night, [morning]))).toEqual(["morning"]);
		expect(ids(overlapsWith(morning, [night]))).toEqual(["night"]);
	});

	it("looks for the next session in the same room on the same day", () => {
		const list = [
			make("third", { start: at("15:00") }),
			make("second", { start: at("14:00") }),
			make("first", { start: at("12:30") }),
			make("overlapping", { start: at("12:29") }),
			make("other room", { start: at("13:00"), room: "y" }),
			make("other day", { start: at("13:00"), day: 2 }),
		];
		expect(ids(nextInRoom(bare, list))).toEqual(["first", "second"]);
		expect(ids(nextInRoom(bare, list, 1))).toEqual(["first"]);
	});

	it("knows no next session without a room", () => {
		const list = [make("next", { start: at("13:00"), room: "" })];
		expect(nextInRoom(make("s", { room: "" }), list)).toEqual([]);
	});

	it("puts the subtitle or the description on a card", () => {
		const both = { subtitle: "Sub", description: "Text" };
		expect(cardLine(make("s", both))).toBe("Sub");
		expect(cardLine(make("s", { ...both, subtitle: "" }))).toBe("Text");
		expect(cardLine(make("s", { description: "Text", abstract: "Abs" }))).toBe(
			"Abs",
		);
		expect(cardLine(bare)).toBe("");
	});

	it("shows and searches the description without its marks", () => {
		const description = "**Rail**way [radios](https://c3.example/station)";
		const s = make("s", { subtitle: "", description });
		expect(cardLine(s)).toBe("Railway radios");
		const finds = (text: string) => matchesSearch(s, text, ["description"]);
		expect(finds("railway radios")).toBe(true);
		expect(finds("station")).toBe(false);
	});
});

describe("the Overpap filter", () => {
	const kept = make("kept", { start: at("12:00") });
	const clashing = make("clashing", { start: at("12:15") });
	const free = make("free", { start: at("14:00") });
	const list = [kept, clashing, free];
	const chosen = (value: string) =>
		ids(
			runQuery({
				sessions: list,
				now,
				text: "",
				searchFields: ["title"],
				allFields: ["title"],
				filters: { ...NO_FILTERS, facets: { overlap: [value] } },
				saved: [kept],
			}).visible,
		);

	it("splits the sessions by whether they overpap a saved one", () => {
		expect(chosen("Overpaps")).toEqual(["clashing"]);
		expect(chosen("No overpap")).toEqual(["kept", "free"]);
	});

	it("counts both options against the saved sessions", () => {
		expect(
			facetOptions(list, "overlap", { tracks }, [], [kept]).map(
				({ value, count }) => [value, count],
			),
		).toEqual([
			["Overpaps", 1],
			["No overpap", 2],
		]);
	});

	it("sorts by overpap with the most lost first, then the other way", () => {
		const first = nextSort(BY_TIME, "overlap");
		expect(first).toEqual({ key: "overlap", direction: -1 });
		expect(nextSort(first, "overlap")).toEqual({
			key: "overlap",
			direction: 1,
		});
	});
});
