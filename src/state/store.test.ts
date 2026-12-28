import { beforeEach, describe, expect, test } from "bun:test";
import { batch, effect, type Signal } from "@preact/signals";
import { DEFAULT_FIELDS, FIELDS, MAIN_HALLS } from "../core/fields";
import { ALL_LANGUAGES, ALL_TYPES, DEFAULT_FILTERS } from "../core/query";
import type { FieldState, Payload, Session, Settings } from "../core/types";
import { reviveSchedule } from "../core/wire";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import * as store from "./store";

const feed = reviveSchedule(sample as Payload);
const at = (time: string, date = "2026-12-27") =>
	new Date(`${date}T${time}:00+01:00`);

const writable = {
	schedule: store.schedule,
	dataStatus: store.dataStatus,
	now: store.now,
	layout: store.layout,
	systemTheme: store.systemTheme,
	view: store.view,
	theme: store.theme,
	fields: store.fields,
	startLanguages: store.startLanguages,
	filters: store.filters,
	languagesChosen: store.languagesChosen,
	saved: store.saved,
	detailsUndo: store.detailsUndo,
	day: store.day,
	searchText: store.searchText,
	selectedId: store.selectedId,
	savedOnly: store.savedOnly,
	sort: store.sort,
	nowExpanded: store.nowExpanded,
	fieldsPanelOpen: store.fieldsPanelOpen,
	viewMenuOpen: store.viewMenuOpen,
	filtersOpen: store.filtersOpen,
	skippedOpen: store.skippedOpen,
	openFacet: store.openFacet,
	facetSearch: store.facetSearch,
	jumpSpy: store.jumpSpy,
};
const startValues = Object.entries(writable).map(
	([name, state]) => [name, state.value] as const,
);

const get = (title: string): Session => {
	const found = feed.sessions.find((s) => s.title.startsWith(title));
	if (!found) throw new Error(`No sample session starts with ${title}`);
	return found;
};
const make = (id: string, over: Partial<Session> = {}): Session => ({
	id,
	title: id,
	start: at("12:00"),
	minutes: 30,
	day: 1,
	room: "fork",
	type: "official",
	languages: ["en"],
	speakers: [],
	recorded: null,
	interpretations: [],
	format: "Talk",
	url: `https://example.org/${id}`,
	...over,
});
const load = (sessions: Session[]) => {
	store.schedule.value = { ...feed, sessions };
};
const ids = (sessions: Session[]) => sessions.map((s) => s.id);
const visible = () => store.query.value.visible;
const setFields = (over: Partial<FieldState>) => {
	store.fields.value = { ...DEFAULT_FIELDS, ...over };
};
const sorted = (keys: string[]) => keys.toSorted();
const updates = (read: () => unknown, action: () => void): number => {
	let runs = 0;
	const stop = effect(() => {
		read();
		runs++;
	});
	action();
	stop();
	return runs - 1;
};

const talk = get("Notes from");
const german = get("Bikesharing");
const finished = get("Science fiction brunch");
const tomorrow = make("tomorrow", { day: 2, start: at("12:00", "2026-12-28") });

beforeEach(() => {
	for (const [name, value] of startValues) {
		(writable[name as keyof typeof writable] as Signal<unknown>).value = value;
	}
	store.now.value = at("12:05");
	store.schedule.value = feed;
});

test("starts in the List view of Day 1 without data", () => {
	const { now, ...values } = Object.fromEntries(startValues);
	expect(now).toBeInstanceOf(Date);
	expect(values).toEqual({
		schedule: null,
		dataStatus: { phase: "loading", dataAt: null, problem: null },
		layout: "desktop",
		systemTheme: "light",
		view: "list",
		theme: null,
		fields: DEFAULT_FIELDS,
		startLanguages: { en: true, de: false, other: true },
		filters: DEFAULT_FILTERS,
		languagesChosen: false,
		saved: new Set(),
		detailsUndo: [],
		day: 1,
		searchText: "",
		selectedId: null,
		savedOnly: false,
		sort: { key: "date", direction: 1 },
		nowExpanded: false,
		fieldsPanelOpen: false,
		viewMenuOpen: false,
		filtersOpen: false,
		skippedOpen: false,
		openFacet: "",
		facetSearch: {},
		jumpSpy: "",
	});
});

describe("schedule", () => {
	test("has no sessions and tracks, but every field, before the data is there", () => {
		store.schedule.value = null;
		expect(store.sessions.value).toEqual([]);
		expect(store.daySessions.value).toEqual([]);
		expect(store.timeline.value.height).toBe(0);
		expect(store.fieldContext.value).toEqual({ tracks: [] });
		expect(store.available.value).toEqual(FIELDS);
		expect(store.current.value).toBeNull();
	});

	test("gives its sessions and tracks", () => {
		expect(store.sessions.value).toBe(feed.sessions);
		expect(store.fieldContext.value).toEqual({ tracks: feed.tracks });
	});

	test("offers a field once a session has a value for it", () => {
		const keys = () => store.available.value.map((f) => f.key);
		expect(keys()).not.toContain("host");
		expect(store.activeFields.value.search).not.toContain("host");
		load([make("hosted", { host: "komona" })]);
		expect(keys()).toContain("host");
		expect(store.activeFields.value.search).toContain("host");
	});

	test("narrows to the sessions of the chosen day", () => {
		load([talk, tomorrow]);
		expect(store.daySessions.value).toEqual([talk]);
		store.selectDay(2);
		expect(store.daySessions.value).toEqual([tomorrow]);
	});
});

describe("a session that still runs from an earlier day", () => {
	const night = make("night", {
		title: "Workshop through the night",
		start: at("11:00"),
		minutes: 30 * 60,
		type: "assembly",
	});
	const noon = (date: string) => at("12:05", date);

	beforeEach(() => {
		load([night, tomorrow]);
		store.now.value = noon("2026-12-28");
		store.day.value = 2;
	});

	test("is on now today, until it ends", () => {
		expect(store.listGroups.value).toMatchObject([
			{ id: "now", sessions: [tomorrow, night] },
		]);
		expect(store.tableGroups.value).toMatchObject([
			{ id: "now", sessions: [night, tomorrow] },
		]);
		store.now.value = at("17:00", "2026-12-28");
		store.setShowFinished(true);
		expect(ids(visible())).toEqual(["tomorrow"]);
		store.selectDay(1);
		expect(ids(visible())).toEqual(["night"]);
	});

	test("follows the search, the filters and Saved", () => {
		expect(ids(store.countPool.value)).toEqual(["night", "tomorrow"]);
		store.setSearch("through the night");
		expect(ids(visible())).toEqual(["night"]);
		store.setSearch("");
		store.toggleType("assembly");
		expect(ids(visible())).toEqual(["tomorrow"]);
		store.toggleType("assembly");
		store.toggleSaved("night");
		store.toggleSaved("tomorrow");
		store.toggleSavedOnly();
		expect(ids(visible())).toEqual(["night", "tomorrow"]);
		expect(store.shownClashes.value).toBe(2);
	});

	test("opens on the day shown when that day has it, else on its own day", () => {
		store.openSession("night");
		expect(store.current.value).toBe(night);
		expect(store.day.value).toBe(2);
		store.selectDay(3);
		store.openSession("night");
		expect(store.day.value).toBe(1);
	});

	test("is on no day that the schedule does not hold", () => {
		store.day.value = 9;
		expect(store.daySessions.value).toEqual([]);
		expect(store.timeline.value.height).toBe(0);
	});

	test("starts at the top of the Fahrplan grid", () => {
		const { from, rooms } = store.timeline.value;
		expect(from).toEqual(at("12:00", "2026-12-28"));
		const blocks = rooms.flatMap((room) => room.blocks);
		expect(blocks.map((b) => [b.session.id, b.top])).toEqual([
			["night", 0],
			["tomorrow", 0],
		]);
	});
});

describe("query", () => {
	test("shows what is still to come with the default filters", () => {
		expect(visible()).toHaveLength(45);
		expect(visible()).not.toContain(german);
		expect(visible()).not.toContain(finished);
	});

	test("follows the clock", () => {
		store.now.value = at("23:00");
		expect(visible()).toEqual([]);
	});

	test("searches the active fields and counts matches in the other ones", () => {
		store.setSearch("schrems");
		expect(visible()).toEqual([get("The big lobby")]);
		setFields({ search: ["title"] });
		expect(store.query.value).toEqual({
			visible: [],
			hiddenByFilters: 0,
			foundElsewhere: 1,
		});
	});

	test("shows only the saved sessions while Saved is on", () => {
		store.toggleSaved(finished.id);
		store.toggleSaved(german.id);
		expect(visible()).toHaveLength(45);
		store.toggleSavedOnly();
		expect(visible()).toEqual([finished]);
		expect(store.query.value.hiddenByFilters).toBe(1);
	});

	test("is looking for something while there is a search text or Saved is on", () => {
		expect(store.looking.value).toBe(false);
		store.setSearch("  ");
		expect(store.looking.value).toBe(false);
		store.setSearch(" a ");
		expect(store.looking.value).toBe(true);
		store.setSearch("");
		store.toggleSavedOnly();
		expect(store.looking.value).toBe(true);
	});

	test("counts the sessions of the day that are not over, or all of them", () => {
		load([finished, talk, german, tomorrow]);
		expect(store.countPool.value).toEqual([talk, german]);
		store.setShowFinished(true);
		expect(store.countPool.value).toEqual([finished, talk, german]);
	});
});

describe("filters in use", () => {
	const inAccess = () => visible().every((s) => s.room === "access");

	test("a chosen value hides sessions only while its filter is in use", () => {
		store.toggleFacetValue("room", "access");
		expect(inAccess()).toBe(true);
		expect(store.planRooms.value).toEqual(["access"]);
		expect(store.filtersMoved.value).toBe(true);

		store.toggleFieldUse("filter", "room");
		expect(visible()).toHaveLength(45);
		expect(store.planRooms.value).toEqual(MAIN_HALLS);
		expect(store.filtersMoved.value).toBe(false);
		expect(store.filters.value.facets.room).toEqual(["access"]);

		store.toggleFieldUse("filter", "room");
		expect(inAccess()).toBe(true);
		expect(store.planRooms.value).toEqual(["access"]);
		expect(store.filtersMoved.value).toBe(true);
	});

	test("the other filters keep working when one is switched off", () => {
		store.toggleFacetValue("room", "access");
		store.toggleFacetValue("track", "Hardware");
		store.toggleFieldUse("filter", "room");
		expect(visible().length).toBeGreaterThan(0);
		expect(visible().every((s) => s.track === "Hardware")).toBe(true);
	});

	test("switched-off types show again until the Type filter comes back", () => {
		store.toggleType("official");
		expect(visible()).not.toContain(talk);
		expect(store.filtersMoved.value).toBe(true);

		store.toggleFieldUse("filter", "type");
		expect(visible()).toContain(talk);
		expect(store.filtersMoved.value).toBe(false);
		expect(store.filters.value.types.official).toBe(false);

		store.toggleFieldUse("filter", "type");
		expect(visible()).not.toContain(talk);
	});

	test("every language shows without the Language filter, with nothing to reset", () => {
		store.toggleFieldUse("filter", "language");
		expect(visible()).toContain(german);
		expect(store.filtersMoved.value).toBe(false);
		store.toggleLanguage("en");
		expect(visible()).toContain(talk);
		expect(store.filtersMoved.value).toBe(false);

		store.toggleFieldUse("filter", "language");
		expect(visible()).not.toContain(german);
		expect(visible()).not.toContain(talk);
		expect(store.filtersMoved.value).toBe(true);
	});

	test("a filter on a field without data waits for the data", () => {
		setFields({ filter: ["host"] });
		store.toggleFacetValue("host", "komona");
		store.toggleFieldUse("filter", "room");
		store.toggleFieldUse("filter", "room");
		expect(visible()).toContain(talk);
		expect(store.filtersMoved.value).toBe(false);

		const hosted = make("hosted", { host: "komona" });
		load([talk, hosted]);
		expect(visible()).toEqual([hosted]);
		expect(store.filtersMoved.value).toBe(true);
	});

	test("there is something to reset once a filter differs from its start", () => {
		expect(store.filtersMoved.value).toBe(false);
		store.toggleLanguage("de");
		expect(store.filtersMoved.value).toBe(true);
		store.toggleLanguage("de");
		expect(store.filtersMoved.value).toBe(false);
		store.setShowFinished(true);
		expect(store.filtersMoved.value).toBe(true);
	});

	test("finished sessions stay shown without any filter field", () => {
		setFields({ filter: [] });
		store.setShowFinished(true);
		expect(visible()).toEqual(feed.sessions);
		expect(store.filtersMoved.value).toBe(true);
	});
});

describe("languages at the start", () => {
	const { languages } = store.filters.value;

	test("tick German for a browser that lists it", () => {
		const count = updates(store.currentSettings, () =>
			store.startWithLanguages(["en-US", "de-AT"]),
		);
		expect(store.filters.value).toEqual({
			...DEFAULT_FILTERS,
			languages: ALL_LANGUAGES,
		});
		expect(store.languagesChosen.value).toBe(false);
		expect(store.filtersMoved.value).toBe(false);
		expect(count).toBe(1);
	});

	test("leave German out for any other browser", () => {
		store.startWithLanguages(["fr-FR", "en"]);
		expect(store.filters.value).toEqual(DEFAULT_FILTERS);
		expect(store.filtersMoved.value).toBe(false);
	});

	test("are what Reset goes back to", () => {
		store.startWithLanguages(["de"]);
		store.toggleLanguage("de");
		expect(store.filtersMoved.value).toBe(true);
		expect(store.languagesChosen.value).toBe(true);
		const count = updates(store.currentSettings, store.resetFilters);
		expect(store.filters.value.languages).toEqual(ALL_LANGUAGES);
		expect(store.filtersMoved.value).toBe(false);
		expect(store.languagesChosen.value).toBe(false);
		expect(count).toBe(1);
	});

	test("leave nothing to reset once the Language filter is switched off", () => {
		store.startWithLanguages(["de"]);
		store.toggleFieldUse("filter", "language");
		expect(store.filtersMoved.value).toBe(false);
	});

	test("count as chosen once a tick changed, even back to the start", () => {
		const count = updates(store.currentSettings, () =>
			store.toggleLanguage("de"),
		);
		expect(count).toBe(1);
		store.toggleLanguage("de");
		expect(store.filters.value.languages).toEqual(languages);
		expect(store.languagesChosen.value).toBe(true);
	});

	test("count as chosen when showing everything ticks one more", () => {
		const count = updates(store.currentSettings, store.showAllFilters);
		expect(store.languagesChosen.value).toBe(true);
		expect(count).toBe(1);
	});

	test("do not count as chosen when all were ticked anyway, or for another filter", () => {
		store.startWithLanguages(["de"]);
		store.showAllFilters();
		store.toggleType("sos");
		store.setShowFinished(true);
		expect(store.languagesChosen.value).toBe(false);
	});
});

describe("filter actions", () => {
	test("toggleLanguage flips one language", () => {
		store.toggleLanguage("de");
		expect(store.filters.value).toEqual({
			...DEFAULT_FILTERS,
			languages: ALL_LANGUAGES,
		});
		store.toggleLanguage("en");
		expect(store.filters.value.languages).toEqual({
			en: false,
			de: true,
			other: true,
		});
	});

	test("toggleType flips one type", () => {
		store.toggleType("sos");
		expect(store.filters.value).toEqual({
			...DEFAULT_FILTERS,
			types: { ...ALL_TYPES, sos: false },
		});
		store.toggleType("sos");
		expect(store.filters.value).toEqual(DEFAULT_FILTERS);
	});

	test("toggleFacetValue adds and removes one value", () => {
		store.toggleFacetValue("room", "access");
		store.toggleFacetValue("room", "fork");
		store.toggleFacetValue("track", "Science");
		expect(store.filters.value).toEqual({
			...DEFAULT_FILTERS,
			facets: { room: ["access", "fork"], track: ["Science"] },
		});
		store.toggleFacetValue("room", "access");
		expect(store.filters.value.facets).toEqual({
			room: ["fork"],
			track: ["Science"],
		});
	});

	test("setShowFinished changes nothing else", () => {
		store.toggleType("sos");
		const before = store.filters.value;
		store.setShowFinished(true);
		expect(store.filters.value).toEqual({ ...before, showFinished: true });
		store.setShowFinished(false);
		expect(store.filters.value).toEqual(before);
	});

	describe("clear the values of switched-off filters too", () => {
		beforeEach(() => {
			store.toggleFacetValue("room", "access");
			store.toggleType("official");
			store.toggleLanguage("en");
			store.setShowFinished(true);
			setFields({ filter: [] });
		});

		test("resetFilters", () => {
			store.resetFilters();
			expect(store.filters.value).toEqual(DEFAULT_FILTERS);
		});

		const widened = {
			languages: ALL_LANGUAGES,
			types: ALL_TYPES,
			facets: {},
			showFinished: true,
		};

		test("showAllFilters, which leaves the search alone", () => {
			store.setSearch("signal");
			store.toggleSavedOnly();
			store.showAllFilters();
			expect(store.filters.value).toEqual(widened);
			expect(store.searchText.value).toBe("signal");
			expect(store.savedOnly.value).toBe(true);
		});

		test("the fix show-all, which also ends the search and Saved", () => {
			store.setSearch("signal");
			store.toggleSavedOnly();
			store.applyFix(["show-all"]);
			expect(store.filters.value).toEqual(widened);
			expect(store.searchText.value).toBe("");
			expect(store.savedOnly.value).toBe(false);
		});
	});
});

describe("fields", () => {
	const filled = () =>
		load([make("filled", { subtitle: "Second line", host: "komona" })]);

	test("toggleFieldUse switches one use of a field", () => {
		store.toggleFieldUse("show", "speakers");
		expect(store.fields.value).toEqual({
			...DEFAULT_FIELDS,
			show: [...DEFAULT_FIELDS.show, "speakers"],
		});
		store.toggleFieldUse("show", "speakers");
		expect(store.fields.value).toEqual(DEFAULT_FIELDS);
	});

	test("toggleFieldUse keeps the choices for fields without data", () => {
		store.toggleFieldUse("search", "room");
		expect(sorted(store.fields.value.search)).toEqual(
			sorted(DEFAULT_FIELDS.search.filter((key) => key !== "room")),
		);
		store.toggleFieldUse("search", "room");
		expect(sorted(store.fields.value.search)).toEqual(
			sorted(DEFAULT_FIELDS.search),
		);
		expect(store.activeFields.value.search).not.toContain("subtitle");
		filled();
		expect(store.activeFields.value.search).toContain("subtitle");
		expect(store.activeFields.value.search).toContain("host");
	});

	test("toggleFieldUse keeps the last column with data", () => {
		setFields({ show: ["title", "subtitle"] });
		store.toggleFieldUse("show", "title");
		expect(sorted(store.fields.value.show)).toEqual(["subtitle", "title"]);
		expect(store.activeFields.value.show).toEqual(["title"]);
	});

	test("toggleFieldUse adds to the title when no chosen field has data", () => {
		setFields({ search: ["subtitle"] });
		expect(store.activeFields.value.search).toEqual(["title"]);
		store.toggleFieldUse("search", "room");
		expect(sorted(store.activeFields.value.search)).toEqual(["room", "title"]);
		expect(sorted(store.fields.value.search)).toEqual([
			"room",
			"subtitle",
			"title",
		]);
	});

	test("switching a filter on opens its section, and nothing else does", () => {
		store.toggleFieldUse("filter", "speakers");
		expect(store.openFacet.value).toBe("speakers");
		store.toggleFieldUse("filter", "room");
		expect(store.fields.value.filter).not.toContain("room");
		expect(store.openFacet.value).toBe("speakers");
		store.toggleFieldUse("show", "track");
		store.toggleFieldUse("search", "format");
		expect(store.openFacet.value).toBe("speakers");
	});

	test.each(["type", "language"])(
		"the %s filter has no folding section to open",
		(key) => {
			store.toggleFacet("room");
			store.toggleFieldUse("filter", key);
			store.toggleFieldUse("filter", key);
			expect(store.activeFields.value.filter).toContain(key);
			expect(store.openFacet.value).toBe("room");
		},
	);

	test("searchOnlyTableFields searches the columns and keeps the choices without data", () => {
		setFields({ show: ["title", "room", "host"] });
		store.searchOnlyTableFields();
		expect(store.activeFields.value.search).toEqual(["title", "room"]);
		expect(store.fields.value).toEqual({
			...DEFAULT_FIELDS,
			show: ["title", "room", "host"],
			search: ["title", "room", "subtitle", "host"],
		});
		filled();
		expect(sorted(store.activeFields.value.search)).toEqual([
			"host",
			"room",
			"subtitle",
			"title",
		]);
	});

	test("searchEveryField searches all fields with data and keeps the choices without", () => {
		setFields({ search: ["title", "subtitle"] });
		store.searchEveryField();
		const withData = store.available.value
			.filter((f) => !f.usesSaved)
			.map((f) => f.key);
		expect(store.activeFields.value.search).toEqual(withData);
		expect(store.fields.value).toEqual({
			...DEFAULT_FIELDS,
			search: [...withData, "subtitle"],
		});
	});

	test("resetFields brings the first choices back", () => {
		setFields({ show: ["title"], search: ["title"], filter: [] });
		store.resetFields();
		expect(store.fields.value).toEqual(DEFAULT_FIELDS);
	});
});

describe("list groups", () => {
	const onNow = () => {
		const [group] = store.listGroups.value;
		return [group?.id, group?.sessions.length, group?.more];
	};

	test("folds what is on now after four, on the phone after three", () => {
		expect(onNow()).toEqual(["now", 4, 8]);
		store.layout.value = "phone";
		expect(onNow()).toEqual(["now", 3, 9]);
	});

	test("unfolds on request", () => {
		store.expandNow();
		expect(onNow()).toEqual(["now", 12, 0]);
	});

	test("unfolds while looking for something", () => {
		for (const { id } of visible()) store.toggleSaved(id);
		store.toggleSavedOnly();
		expect(onNow()).toEqual(["now", 12, 0]);
	});

	test("tells the time to the next start", () => {
		expect(store.listGroups.value[1]).toMatchObject({
			heading: "12:10",
			note: "in 5 min",
		});
	});

	test("says earlier today until the day shown is over", () => {
		load([finished, tomorrow]);
		store.filters.value = { ...DEFAULT_FILTERS, showFinished: true };
		const note = () => store.listGroups.value.at(-1)?.note;
		store.now.value = at("05:59", "2026-12-28");
		expect(note()).toBe("earlier today");
		store.now.value = at("06:00", "2026-12-28");
		expect(note()).toBe("");
		store.day.value = 2;
		store.now.value = at("13:00", "2026-12-28");
		expect(note()).toBe("earlier today");
	});
});

describe("table groups", () => {
	const groups = () => store.tableGroups.value.map((group) => group.id);

	test("stand in time order until a column is sorted", () => {
		expect(groups()).toEqual(["now", "next"]);
		store.sortBy("title");
		expect(groups()).toEqual(["all"]);
		const titles = store.tableGroups.value.flatMap((group) =>
			group.sessions.map((s) => s.title.toLowerCase()),
		);
		expect(titles).toHaveLength(45);
		expect(titles).toEqual(titles.toSorted((a, b) => a.localeCompare(b)));
	});

	test("ignore the sorting on the phone", () => {
		store.sortBy("title");
		store.layout.value = "phone";
		expect(store.activeSort.value).toEqual({ key: "date", direction: 1 });
		expect(groups()).toEqual(["now", "next"]);
		store.layout.value = "desktop";
		expect(store.activeSort.value).toEqual({ key: "title", direction: 1 });
	});

	test("sortBy flips the direction the second time, sortByTime goes back", () => {
		store.sortBy("room");
		store.sortBy("room");
		expect(store.sort.value).toEqual({ key: "room", direction: -1 });
		store.sortByTime();
		expect(store.sort.value).toEqual({ key: "date", direction: 1 });
	});
});

describe("Fahrplan", () => {
	const blocks = (room: string) =>
		store.timeline.value.rooms.find((r) => r.room === room)?.blocks ?? [];

	test("shows the main halls with the sessions the filters hide", () => {
		expect(store.timeline.value.rooms.map((r) => r.room)).toEqual(MAIN_HALLS);
		expect(blocks("access").map((block) => block.session)).toContain(german);
	});

	test("shows the chosen rooms instead", () => {
		store.toggleFacetValue("room", "komonin");
		expect(store.timeline.value.rooms.map((r) => r.room)).toEqual(["komonin"]);
		expect(blocks("komonin").length).toBeGreaterThan(0);
	});

	test("orders the chosen rooms and keeps the stored choice as it was made", () => {
		const chosen = ["komonin", "fork", "access"];
		for (const room of chosen) store.toggleFacetValue("room", room);
		expect(store.planRooms.value).toEqual(["access", "fork", "komonin"]);
		expect(store.currentSettings().filters.facets.room).toEqual(chosen);
	});

	test("counts finished sessions as matches while browsing, and all results while looking", () => {
		const over = make("over", { start: at("11:00") });
		const german = make("german", { languages: ["de"] });
		load([over, german, make("next"), tomorrow]);
		const matches = () => ids(store.gridMatches.value);
		expect(matches()).toEqual(["over", "next"]);
		store.setSearch("over");
		expect(matches()).toEqual(["over"]);
		store.setSearch("german");
		expect(matches()).toEqual([]);
		store.setSearch("");
		store.toggleSavedOnly();
		expect(matches()).toEqual([]);
	});

	describe("of an evening that runs past midnight", () => {
		const nextDate = "2026-12-28";
		const late = make("late", { start: at("23:30"), minutes: 60 });
		const parallel = make("parallel", { start: at("23:40"), minutes: 60 });
		const night = make("night", { start: at("00:15", nextDate) });
		const last = make("last", { start: at("05:30", nextDate), room: "access" });
		const over = make("over", { start: at("22:00") });
		const elsewhere = make("elsewhere", { start: at("23:30"), room: "Bar" });
		const morning = make("morning", { start: at("06:00", nextDate), day: 2 });
		const cards = () =>
			store.planCardGroups.value.map((group) => [
				group.id,
				ids(group.sessions),
			]);

		beforeEach(() => {
			load([last, morning, night, parallel, elsewhere, over, late]);
			store.now.value = at("23:45");
		});

		test("the cards run on to 06:00, with every parallel session of a room", () => {
			expect(cards()).toEqual([
				["now", ["late", "parallel"]],
				["next", ["night", "last"]],
			]);
			store.selectDay(2);
			expect(cards()).toEqual([["next", ["morning"]]]);
		});

		test("the cards move on after midnight", () => {
			store.now.value = at("00:35", nextDate);
			store.setShowFinished(true);
			expect(cards()).toEqual([
				["now", ["parallel", "night"]],
				["next", ["last"]],
				["over", ["over", "late"]],
			]);
		});

		test("the cards stay in time order when the table is sorted", () => {
			store.sortBy("title");
			expect(cards().map(([id]) => id)).toEqual(["now", "next"]);
		});

		test("the cards follow the search and the chosen rooms", () => {
			store.toggleFacetValue("room", "Bar");
			expect(cards()).toEqual([["now", ["elsewhere"]]]);
			store.toggleFacetValue("room", "Bar");
			store.setSearch("parallel");
			expect(cards()).toEqual([["now", ["parallel"]]]);
		});

		test("the grid gives parallel sessions their own lanes", () => {
			const lanes = blocks("fork").map((b) => [b.session.id, b.lane, b.lanes]);
			expect(lanes).toEqual([
				["over", 0, 1],
				["late", 0, 3],
				["parallel", 1, 3],
				["night", 2, 3],
			]);
			expect(blocks("access").map((b) => b.session.id)).toEqual(["last"]);
		});
	});
});

describe("count of the sessions the view shows", () => {
	const soon = make("soon", { start: at("12:30") });
	const live = make("live", { room: "access" });
	const alsoLive = make("also live");
	const bar = make("bar", { room: "Bar" });

	beforeEach(() => load([soon, live, alsoLive, bar, tomorrow]));

	test.each(["list", "table"] as const)(
		"is every match in the %s view",
		(view) => {
			store.setView(view);
			expect(store.shownCount.value).toBe(4);
			store.setSearch("bar");
			expect(store.shownCount.value).toBe(1);
		},
	);

	test("is only what the planned rooms hold in the Fahrplan", () => {
		store.setView("plan");
		expect(store.shownCount.value).toBe(3);
		store.setSearch("bar");
		expect(store.shownCount.value).toBe(0);
		store.toggleFacetValue("room", "Bar");
		expect(store.shownCount.value).toBe(1);
	});
});

describe("details", () => {
	const shown = () => [store.current.value, store.detailsOpen.value];

	test("show the first session next to the desktop list", () => {
		expect(shown()).toEqual([get("Frikadellendiplom"), true]);
	});

	test("stay closed next to an empty list", () => {
		load([]);
		expect(shown()).toEqual([null, false]);
	});

	describe("of the first row, which nobody chose", () => {
		const first = make("first");
		const second = make("second", { start: at("12:15") });
		const id = () => store.current.value?.id;

		beforeEach(() => {
			load([first, second, tomorrow]);
			store.toggleSaved("first");
			store.toggleSaved("second");
			store.now.value = at("12:31");
		});

		test("stay when the session leaves the list, and out of the address", () => {
			expect(ids(visible())).toEqual(["second"]);
			expect(shown()).toEqual([first, true]);
			expect(store.selectedId.value).toBeNull();
		});

		test("take over what fresh data says about the session", () => {
			const moved = { ...first, room: "access" };
			load([second, moved]);
			expect(shown()).toEqual([moved, true]);
		});

		test("stay when the session is saved or no longer saved", () => {
			store.now.value = at("12:05");
			store.toggleSavedOnly();
			expect(id()).toBe("first");
			store.toggleSaved("first");
			expect(ids(visible())).toEqual(["second"]);
			expect(id()).toBe("first");
			store.toggleSaved("first");
			expect(id()).toBe("first");
		});

		test.each([
			["spaces in the search", () => store.setSearch("  ")],
			[
				"another column in the table",
				() => store.toggleFieldUse("show", "speakers"),
			],
		])("stay after %s", (_, change) => {
			change();
			expect(id()).toBe("first");
		});

		test.each([
			["a search", () => store.setSearch("fork")],
			["a filter", () => store.setShowFinished(true)],
			[
				"a change of the searched fields",
				() => store.toggleFieldUse("search", "room"),
			],
			[
				"a change of the filters in use",
				() => store.toggleFieldUse("filter", "room"),
			],
			["the Saved toggle", () => store.toggleSavedOnly()],
			["fresh data without the session", () => load([second])],
			[
				"a visit to another view",
				() => {
					store.setView("table");
					expect(id()).toBeUndefined();
					store.setView("list");
				},
			],
			[
				"a visit to the phone layout",
				() => {
					store.layout.value = "phone";
					expect(id()).toBeUndefined();
					store.layout.value = "desktop";
				},
			],
			[
				"another session was open",
				() => {
					store.openSession("tomorrow");
					store.openSession("second");
					store.closeSession();
				},
			],
		])("give way to the first row after %s", (_, change) => {
			change();
			expect(id()).toBe("second");
		});

		test("follow the visitor to another day and stay there too", () => {
			const later = make("later", {
				day: 2,
				start: at("12:15", "2026-12-28"),
			});
			load([first, second, tomorrow, later]);
			store.selectDay(2);
			expect(id()).toBe("tomorrow");
			store.now.value = at("12:31", "2026-12-28");
			expect(ids(visible())).toEqual(["later"]);
			expect(id()).toBe("tomorrow");
		});

		test("stay while the list is empty, until it has a first row again", () => {
			store.setSearch("nothing like it");
			expect(ids(visible())).toEqual([]);
			expect(shown()).toEqual([first, true]);
			store.setSearch("");
			expect(id()).toBe("second");
			store.setSearch("nothing like it");
			load([make("nothing like it"), second]);
			expect(id()).toBe("nothing like it");
		});

		test("take the first row when the list fills by itself", () => {
			store.toggleSaved("first");
			store.toggleSaved("second");
			store.toggleSavedOnly();
			expect(id()).toBe("first");
			store.toggleSaved("second");
			expect(id()).toBe("second");
			store.toggleSaved("first");
			expect(id()).toBe("second");
		});

		test("go when fresh data no longer has the session of an empty list", () => {
			store.setSearch("nothing like it");
			load([second]);
			expect(shown()).toEqual([null, false]);
		});

		test("appear once an empty list has a session", () => {
			load([]);
			expect(id()).toBeUndefined();
			load([second]);
			expect(id()).toBe("second");
		});
	});

	test.each(["table", "plan"] as const)(
		"wait for a choice in the desktop %s view",
		(view) => {
			store.setView(view);
			expect(shown()).toEqual([null, false]);
			store.openSession(talk.id);
			expect(shown()).toEqual([talk, true]);
			store.closeSession();
			expect(shown()).toEqual([null, false]);
		},
	);

	test("wait for a choice on the phone", () => {
		store.layout.value = "phone";
		expect(shown()).toEqual([null, false]);
		store.openSession(talk.id);
		expect(shown()).toEqual([talk, true]);
	});

	test("show the chosen session even when the filters hide it", () => {
		store.openSession(german.id);
		expect(shown()).toEqual([german, true]);
	});

	test("ignore an id that names no session", () => {
		store.setView("table");
		store.openSession("gone");
		expect(store.selectedId.value).toBe("gone");
		expect(store.day.value).toBe(1);
		expect(shown()).toEqual([null, false]);
	});

	test("opening a session of another day goes to that day in one step", () => {
		load([talk, tomorrow]);
		const count = updates(
			() => [store.selectedId.value, store.day.value],
			() => store.openSession("tomorrow"),
		);
		expect(store.day.value).toBe(2);
		expect(shown()).toEqual([tomorrow, true]);
		expect(count).toBe(1);
	});
});

describe("showing the list instead of the Fahrplan", () => {
	const lounge = make("lounge", { room: "lounge", minutes: 5 });
	const shown = () => [
		store.view.value,
		store.filters.value.showFinished,
		ids(visible()),
	];

	beforeEach(() => store.setView("plan"));

	test("includes finished sessions when every match is finished", () => {
		load([lounge]);
		store.applyFix(["show-list"]);
		expect(shown()).toEqual(["list", true, ["lounge"]]);
	});

	test("keeps finished sessions hidden while another one matches", () => {
		load([lounge, make("next", { room: "lounge", start: at("13:00") })]);
		store.applyFix(["show-list"]);
		expect(shown()).toEqual(["list", false, ["next"]]);
	});

	test("adds them when the filters hide the rest, but not for a search, which shows them anyway", () => {
		load([lounge, make("next", { type: "sos", start: at("13:00") })]);
		store.toggleType("sos");
		expect(store.emptyScreen.value?.action).toBe(
			"Show the list with finished sessions",
		);
		store.setSearch("lounge");
		expect(store.emptyScreen.value?.action).toBe("Show the list");
		store.applyFix(["show-list"]);
		expect(shown()).toEqual(["list", false, ["lounge"]]);
	});

	test("changes no filter when nothing matches", () => {
		load([{ ...lounge, languages: ["de"] }]);
		store.applyFix(["show-list"]);
		expect(shown()).toEqual(["list", false, []]);
	});
});

describe("showing the main halls instead of the chosen rooms", () => {
	const over = make("over", { minutes: 5 });
	const next = make("next", { start: at("13:00") });
	const upstairs = make("upstairs", {
		room: "attic",
		day: 2,
		start: at("13:00", "2026-12-28"),
	});
	const press = (sessions: Session[], layout: "desktop" | "phone") => {
		load([...sessions, upstairs]);
		store.layout.value = layout;
		store.setView("plan");
		store.toggleFacetValue("room", "attic");
		expect(store.timeline.value.height).toBe(0);
		const count = updates(
			() => store.filters.value,
			() => store.applyFix(["main-halls"]),
		);
		expect(count).toBe(1);
		expect(store.planRooms.value).toEqual(MAIN_HALLS);
		return [store.filters.value.showFinished, store.shownCount.value];
	};

	test("includes finished sessions once the day is over", () => {
		expect(press([over], "phone")).toEqual([true, 1]);
	});

	test("changes nothing about finished ones while another session is to come", () => {
		expect(press([over, next], "phone")).toEqual([false, 1]);
	});

	test("leaves finished ones off when none of them is in the main halls", () => {
		const cellar = make("cellar", { minutes: 5, room: "cellar" });
		expect(press([cellar], "phone")).toEqual([false, 0]);
	});

	test("changes nothing about finished ones in the grid, which shows them", () => {
		expect(press([over], "desktop")[0]).toBe(false);
		expect(ids(store.gridMatches.value)).toEqual(["over"]);
	});
});

describe("showing all sessions of a day", () => {
	const over = make("over", { minutes: 5 });
	const next = make("next", { start: at("13:00") });
	const hideAll = {
		filters: () => store.toggleType("official"),
		search: () => store.setSearch("zeppelin"),
		saved: () => store.toggleSavedOnly(),
	};
	const press = (hide: () => void) => {
		hide();
		expect(ids(visible())).toEqual([]);
		store.applyFix(["show-all"]);
		return [store.filters.value.showFinished, ids(visible())];
	};

	for (const [name, hide] of Object.entries(hideAll)) {
		for (const layout of ["desktop", "phone"] as const) {
			for (const view of ["list", "table", "plan"] as const) {
				if (layout === "desktop" && view === "plan") continue;
				test(`includes finished ones once the day is over: ${name}, ${layout} ${view}`, () => {
					load([over]);
					store.layout.value = layout;
					store.setView(view);
					expect(press(hide)).toEqual([true, ["over"]]);
					expect(store.shownCount.value).toBe(1);
				});
			}
		}
	}

	test("changes nothing about finished ones while another session is to come", () => {
		load([over, next]);
		expect(press(hideAll.filters)).toEqual([false, ["next"]]);
	});

	test("changes nothing about finished ones in the grid, which shows them", () => {
		load([over]);
		store.setView("plan");
		expect(press(hideAll.filters)).toEqual([false, []]);
		expect(ids(store.gridMatches.value)).toEqual(["over"]);
	});
});

describe("the button of an empty screen", () => {
	const over = { minutes: 5 };
	const next = { start: at("13:00") };
	const onDay2 = { day: 2, start: at("13:00", "2026-12-28") };
	const screen = () => {
		const { text, action } = store.emptyScreen.value ?? {};
		return [text, action];
	};
	const press = () => store.applyFix(store.emptyScreen.value?.fix ?? []);
	const onScreen = () => {
		if (!store.showsGrid.value) return store.shownCount.value;
		return store.gridMatches.value.filter((s) =>
			store.planRooms.value.includes(s.room),
		).length;
	};

	test("goes to another day with all sessions when the filters hide them", () => {
		load([make("next", next)]);
		store.selectDay(2);
		store.toggleType("official");
		expect(screen()).toEqual([
			"The schedule has no sessions on Day 2.",
			"Go to Day 1 with all sessions",
		]);
		press();
		expect(store.day.value).toBe(1);
		expect(store.filters.value.types).toEqual(ALL_TYPES);
		expect(onScreen()).toBe(1);
	});

	test("goes to another day with its finished sessions", () => {
		load([make("over", over)]);
		store.selectDay(2);
		expect(screen()[1]).toBe("Go to Day 1 with finished sessions");
		press();
		expect(store.filters.value).toEqual({
			...DEFAULT_FILTERS,
			showFinished: true,
		});
		expect(onScreen()).toBe(1);
	});

	test("shows hidden matches outside the main halls in the list", () => {
		load([
			make("owl", { ...next, room: "attic", languages: ["de"] }),
			make("hall", next),
		]);
		store.setView("plan");
		store.setSearch("owl");
		expect(screen()).toEqual([
			"1 match is hidden by your filters.",
			"Show them in the list",
		]);
		press();
		expect(store.view.value).toBe("list");
		expect(store.searchText.value).toBe("owl");
		expect(store.languagesChosen.value).toBe(true);
		expect(ids(visible())).toEqual(["owl"]);
	});

	test("searches every field and shows the hidden matches", () => {
		load([
			make("german", { ...next, speakers: ["Owl"], languages: ["de"] }),
			make("next", next),
		]);
		setFields({ search: ["title"] });
		store.setSearch("owl");
		expect(screen()).toEqual([
			"Nothing in the fields you search, but 1 session matches in another field.",
			"Search every field and show them",
		]);
		press();
		expect(store.activeFields.value.search).toContain("speakers");
		expect(ids(visible())).toEqual(["german"]);
	});

	test("shows the list with all sessions when the main halls have none", () => {
		load([make("next", { ...next, room: "attic" })]);
		store.setView("plan");
		store.toggleType("official");
		expect(screen()).toEqual([
			"The main halls have no sessions on Day 1.",
			"Show the list with all sessions",
		]);
		press();
		expect(store.view.value).toBe("list");
		expect(ids(visible())).toEqual(["next"]);
	});

	test("leaves the main halls out when they have no session either", () => {
		load([
			make("upstairs", { ...next, room: "attic" }),
			make("later", { ...onDay2, room: "cellar" }),
		]);
		store.setView("plan");
		store.toggleFacetValue("room", "cellar");
		expect(screen()).toEqual([
			"None of the rooms you chose has a session on Day 1.",
			"Show the list with all sessions",
		]);
		press();
		expect(store.view.value).toBe("list");
		expect(ids(visible())).toEqual(["upstairs"]);
	});

	test("shows finished sessions when only those match", () => {
		load([make("over", over), make("next", { ...next, type: "sos" })]);
		store.toggleType("sos");
		expect(screen()).toEqual([
			"Every session that matches has finished.",
			"Show finished sessions",
		]);
		press();
		expect(ids(visible())).toEqual(["over"]);
		expect(store.filters.value.types.sos).toBe(false);
	});

	test("shows finished sessions beside the others when asked to", () => {
		load([make("over", over), make("next", next)]);
		store.applyFix(["show-finished"]);
		expect(ids(visible())).toEqual(["over", "next"]);
	});

	test("leaves everything else as it is", () => {
		load([make("next", next)]);
		store.setSearch("zeppelin");
		store.expandNow();
		store.toggleFieldsPanel();
		const chosen = store.fields.value;
		press();
		expect(ids(visible())).toEqual(["next"]);
		expect(store.nowExpanded.value).toBe(true);
		expect(store.fieldsPanelOpen.value).toBe(true);
		expect(store.fields.value).toBe(chosen);
	});

	test("leads to sessions with one press from every state", () => {
		const attic = { room: "attic" };
		const schedules = [
			[make("owl", over)],
			[make("owl", next)],
			[make("a", { ...over, ...attic, speakers: ["Owl"] })],
			[make("a", { ...next, ...attic, type: "sos", speakers: ["Owl"] })],
			[make("a", over), make("owl", { ...next, ...attic, type: "sos" })],
			[make("owl", { ...over, ...attic }), make("b", { ...onDay2, ...attic })],
			[make("a", onDay2)],
		];
		const screens = [
			["desktop", "list"],
			["desktop", "table"],
			["desktop", "plan"],
			["phone", "list"],
			["phone", "table"],
			["phone", "plan"],
		] as const;
		let empty = 0;
		setFields({ search: ["title"] });
		for (const sessions of schedules) {
			load(sessions);
			for (const [layout, view] of screens) {
				for (const day of [1, 2]) {
					for (const text of ["", "owl", "zeppelin"]) {
						for (const saved of [null, [], [sessions[0]?.id as string]]) {
							for (const room of [[], ["attic"], ["cellar"]]) {
								for (const official of [true, false]) {
									batch(() => {
										setFields({ search: ["title"] });
										store.layout.value = layout;
										store.view.value = view;
										store.day.value = day;
										store.searchText.value = text;
										store.savedOnly.value = saved !== null;
										store.saved.value = new Set(saved);
										store.filters.value = {
											...DEFAULT_FILTERS,
											types: { ...ALL_TYPES, official },
											facets: { room },
										};
									});
									expect(store.emptyScreen.value === null).toBe(onScreen() > 0);
									if (onScreen() > 0) continue;
									empty++;
									press();
									expect(onScreen()).toBeGreaterThan(0);
									expect(store.emptyScreen.value).toBeNull();
								}
							}
						}
					}
				}
			}
		}
		expect(empty).toBeGreaterThan(1000);
	});

	test.each([
		["an empty schedule", () => load([])],
		[
			"no schedule",
			() => {
				store.schedule.value = null;
			},
		],
	])("has nothing to lead to with %s", (_, start) => {
		start();
		expect(screen()).toEqual([
			"Your filters hide every session.",
			"Show all sessions",
		]);
		press();
		expect(onScreen()).toBe(0);
	});
});

describe("overlaps with saved sessions", () => {
	const first = make("first", { start: at("13:00"), minutes: 60 });
	const second = make("second", { start: at("13:30"), minutes: 60 });
	const unsaved = make("unsaved", { start: at("13:45") });
	const touching = make("touching", { start: at("14:30") });
	const warnings = () =>
		Object.fromEntries(
			[...store.savedOverlaps.value].map(([id, o]) => [
				id,
				[o.share, o.against],
			]),
		);
	const clashes = () => Object.fromEntries(store.savedClashes.value);
	const spoken = () => store.newClash.value?.count;

	beforeEach(() => {
		store.now.value = at("12:05");
		load([first, second, unsaved, touching]);
		store.saved.value = new Set();
	});

	test("follow every save, and only for saved sessions", () => {
		expect(warnings()).toEqual({});
		store.toggleSaved("first");
		expect(warnings()).toEqual({});
		expect(clashes()).toEqual({});
		store.toggleSaved("second");
		expect(warnings()).toEqual({
			first: ["30 of 60 min", "second"],
			second: ["30 of 60 min", "first"],
		});
		expect(clashes()).toEqual({ first: 1, second: 1 });
		store.toggleSaved("first");
		expect(warnings()).toEqual({});
	});

	test("leave out saved sessions that the schedule no longer holds", () => {
		store.saved.value = new Set(["first", "second"]);
		load([first, unsaved]);
		expect(warnings()).toEqual({});
		expect(clashes()).toEqual({});
	});

	test("are not worked out again when the clock moves", () => {
		store.saved.value = new Set(["first", "second"]);
		const count = updates(
			() => store.savedOverlaps.value,
			() => {
				store.now.value = at("13:10");
			},
		);
		expect(count).toBe(0);
	});

	test("are summed up only for the saved sessions on screen", () => {
		const hall = make("hall", { start: at("13:00"), room: "elsewhere" });
		load([first, second, hall, touching]);
		store.saved.value = new Set(["first", "second", "hall", "touching"]);
		expect(store.shownClashes.value).toBe(0);
		store.toggleSavedOnly();
		expect(store.shownClashes.value).toBe(3);
		store.setView("plan");
		expect(store.shownClashes.value).toBe(2);
		store.setView("list");
		store.setSearch("second");
		expect(store.shownClashes.value).toBe(1);
		store.setSearch("touching");
		expect(store.shownClashes.value).toBe(0);
	});

	test("count the outlined blocks of the grid, and only the cards on the phone", () => {
		const other = make("german", { start: at("13:30"), languages: ["de"] });
		load([first, other, make("late", { day: 2, start: first.start })]);
		store.saved.value = new Set(["first", "german", "late"]);
		store.toggleSavedOnly();
		expect(store.shownClashes.value).toBe(1);
		store.setView("plan");
		expect(store.shownClashes.value).toBe(2);
		store.layout.value = "phone";
		expect(store.shownClashes.value).toBe(1);
	});

	test("are told once for the session just saved, with the count at that moment", () => {
		store.saved.value = new Set(["first"]);
		store.toggleSaved("second");
		expect(spoken()).toBe(1);
		load([first, second, unsaved, touching, make("new", first)]);
		store.now.value = at("12:10");
		expect(spoken()).toBe(1);
		store.saved.value = new Set(["first", "second", "unsaved"]);
		expect(spoken()).toBeUndefined();
	});

	test.each([
		["the search", () => store.setSearch("talk"), () => store.setSearch("")],
		["the day", () => store.selectDay(2), () => store.selectDay(1)],
		["the view", () => store.setView("table"), () => store.setView("list")],
		["a filter", () => store.toggleType("sos"), () => store.toggleType("sos")],
		["Saved", store.toggleSavedOnly, store.toggleSavedOnly],
	])("are not told again after a change of %s and back", (_, change, back) => {
		store.saved.value = new Set(["first"]);
		store.toggleSaved("second");
		expect(spoken()).toBe(1);
		change();
		expect(spoken()).toBeUndefined();
		back();
		expect(spoken()).toBeUndefined();
	});

	test("are told for the session just saved, until something else is chosen", () => {
		store.toggleSaved("first");
		expect(store.newClash.value).toBeNull();
		store.toggleSaved("second");
		expect(store.newClash.value?.id).toBe("second");
		expect(spoken()).toBe(1);
		store.setSearch("talk");
		expect(store.newClash.value).toBeNull();
		store.setSearch("");
		store.toggleSaved("second");
		expect(store.newClash.value).toBeNull();
		store.toggleSaved("second");
		store.toggleSaved("touching");
		expect(store.newClash.value).toBeNull();
	});
});

describe("overlaps in the details", () => {
	const rows = () => ids(store.detailsOverlaps.value);
	const savedIds = () => sorted([...store.saved.value]);

	beforeEach(() => {
		load([
			make("open", { start: at("12:00"), minutes: 60 }),
			make("early", { start: at("11:45") }),
			make("late", { start: at("12:30") }),
			make("apart", { start: at("14:00") }),
		]);
		for (const id of ["open", "late", "early", "apart"]) store.toggleSaved(id);
		store.openSession("open");
	});

	test("are the saved sessions at the same time, in order of start", () => {
		expect(rows()).toEqual(["early", "late"]);
		store.toggleSaved("open");
		expect(rows()).toEqual(["early", "late"]);
		store.closeSession();
		store.layout.value = "phone";
		expect(rows()).toEqual([]);
	});

	test("keep a session that was unsaved there until it is saved again", () => {
		store.toggleSavedInDetails("early");
		expect(savedIds()).toEqual(["apart", "late", "open"]);
		expect(rows()).toEqual(["early", "late"]);
		store.toggleSavedInDetails("early");
		expect(savedIds()).toEqual(["apart", "early", "late", "open"]);
		store.toggleSaved("early");
		expect(rows()).toEqual(["late"]);
	});

	test("do not keep a session that another star removes", () => {
		store.toggleSaved("early");
		expect(rows()).toEqual(["late"]);
		store.toggleSavedInDetails("late");
		store.toggleSaved("late");
		store.toggleSaved("late");
		expect(rows()).toEqual([]);
	});

	test.each([
		["another session is opened", () => store.openSession("apart")],
		[
			"the details are closed",
			() => {
				store.setView("table");
				store.closeSession();
			},
		],
	])("forget what they kept when %s", (_, leave) => {
		store.unsaveInDetails(["early", "late"]);
		leave();
		expect(store.detailsUndo.value).toEqual([]);
		store.openSession("open");
		expect(rows()).toEqual([]);
	});

	test("save exactly the unsaved sessions again on undo", () => {
		store.toggleSaved("late");
		store.unsaveInDetails(["early"]);
		expect(savedIds()).toEqual(["apart", "open"]);
		expect(rows()).toEqual(["early"]);
		store.undoInDetails();
		expect(savedIds()).toEqual(["apart", "early", "open"]);
		expect(store.detailsUndo.value).toEqual([]);
	});

	test("offer the undo for all of them until all are saved again", () => {
		store.unsaveInDetails(["early", "late"]);
		store.toggleSavedInDetails("early");
		expect(store.detailsUndo.value).toEqual(["early", "late"]);
		store.toggleSavedInDetails("late");
		expect(store.detailsUndo.value).toEqual([]);
	});
});

describe("the number of sessions is news", () => {
	const plain = make("plain", { start: at("13:00") });
	const other = make("other", { start: at("15:00") });
	const isNews = () => store.countIsNews.value;

	beforeEach(() => {
		load([plain, other]);
		store.saved.value = new Set();
	});

	test("until a session is saved or removed", () => {
		expect(isNews()).toBe(true);
		store.toggleSaved("plain");
		expect(isNews()).toBe(false);
		store.toggleSaved("plain");
		expect(isNews()).toBe(false);
	});

	test("again after another choice, save or number", () => {
		store.toggleSaved("plain");
		store.setSearch("plain");
		expect(isNews()).toBe(true);
		store.setSearch("");
		store.toggleSaved("plain");
		store.setView("table");
		expect(isNews()).toBe(true);
		store.toggleSaved("plain");
		store.now.value = at("14:00");
		expect(isNews()).toBe(true);
	});

	test("not after a save in another tab", () => {
		store.toggleSaved("plain");
		store.saved.value = new Set(["plain", "other"]);
		expect(isNews()).toBe(false);
	});

	test("when a star is removed in Saved", () => {
		store.saved.value = new Set(["plain", "other"]);
		store.toggleSavedOnly();
		store.toggleSaved("plain");
		expect(isNews()).toBe(true);
	});

	test("when another tab saves the removed session again", () => {
		store.saved.value = new Set(["plain", "other"]);
		store.toggleSavedOnly();
		store.toggleSaved("plain");
		store.saved.value = new Set(["plain", "other"]);
		expect(store.shownCount.value).toBe(2);
		expect(isNews()).toBe(true);
	});

	test("when the clock lowers it after a save and fresh data raises it again", () => {
		store.toggleSaved("plain");
		store.now.value = at("14:00");
		expect(store.shownCount.value).toBe(1);
		load([plain, other, make("new", { start: at("16:00") })]);
		expect(store.shownCount.value).toBe(2);
		expect(isNews()).toBe(true);
	});

	test("not after the next save, when the number changed after an earlier one", () => {
		store.toggleSaved("plain");
		store.now.value = at("14:00");
		store.toggleSaved("other");
		expect(isNews()).toBe(false);
	});
});

describe("saved sessions", () => {
	test("toggleSaved adds and removes one session", () => {
		load([talk, german, tomorrow]);
		store.toggleSaved("tomorrow");
		store.toggleSaved(talk.id);
		expect(store.savedSessions.value).toEqual([talk, tomorrow]);
		store.toggleSaved(talk.id);
		expect(store.savedSessions.value).toEqual([tomorrow]);
	});

	test("toggleSavedOnly flips Saved and forgets the jump position", () => {
		store.setJumpSpy("12:00");
		expect(store.jumpSpy.value).toBe("12:00");
		store.toggleSavedOnly();
		expect(store.savedOnly.value).toBe(true);
		expect(store.jumpSpy.value).toBe("");
		store.toggleSavedOnly();
		expect(store.savedOnly.value).toBe(false);
	});
});

describe("moving around", () => {
	beforeEach(() => {
		store.openSession(talk.id);
		store.setJumpSpy("12:00");
		store.expandNow();
		store.sortBy("room");
		store.toggleFieldsPanel();
		store.toggleViewMenu();
	});

	test("selectDay starts the day afresh and keeps the open session, in one step", () => {
		const count = updates(
			() => [store.day.value, store.selectedId.value],
			() => store.selectDay(2),
		);
		expect(store.day.value).toBe(2);
		expect(store.selectedId.value).toBe(talk.id);
		expect(store.jumpSpy.value).toBe("");
		expect(store.nowExpanded.value).toBe(false);
		expect(count).toBe(1);
	});

	test.each([
		["list", talk.id, "room"],
		["table", null, "room"],
		["plan", null, "date"],
	] as const)(
		"setView to %s leaves %p open and the sorting by %s",
		(view, open, key) => {
			store.setView(view);
			expect(store.view.value).toBe(view);
			expect(store.selectedId.value).toBe(open);
			expect(store.sort.value).toEqual({ key, direction: 1 });
			expect(store.jumpSpy.value).toBe("");
			expect(store.fieldsPanelOpen.value).toBe(false);
			expect(store.viewMenuOpen.value).toBe(false);
		},
	);
});

describe("panels", () => {
	test.each([
		[
			"Fields panel",
			store.fieldsPanelOpen,
			store.toggleFieldsPanel,
			store.closeFieldsPanel,
		],
		[
			"view menu",
			store.viewMenuOpen,
			store.toggleViewMenu,
			store.closeViewMenu,
		],
	] as const)("the %s toggles and closes", (_, open, toggle, close) => {
		toggle();
		expect(open.value).toBe(true);
		toggle();
		expect(open.value).toBe(false);
		toggle();
		close();
		expect(open.value).toBe(false);
	});

	test.each([
		["filters", store.filtersOpen, store.openFilters, store.closeFilters],
		[
			"skipped sessions",
			store.skippedOpen,
			store.openSkipped,
			store.closeSkipped,
		],
	] as const)("the %s open and close", (_, open, show, close) => {
		show();
		expect(open.value).toBe(true);
		close();
		expect(open.value).toBe(false);
	});

	test("one filter section is open at a time", () => {
		store.toggleFacet("room");
		expect(store.openFacet.value).toBe("room");
		store.toggleFacet("track");
		expect(store.openFacet.value).toBe("track");
		store.toggleFacet("track");
		expect(store.openFacet.value).toBe("");
	});

	test("each filter section keeps its own search text", () => {
		store.setFacetSearch("room", "sos");
		store.setFacetSearch("track", "art");
		store.setFacetSearch("room", "bar");
		expect(store.facetSearch.value).toEqual({ room: "bar", track: "art" });
	});
});

describe("theme", () => {
	test("follows the system until it is chosen", () => {
		expect(store.resolvedTheme.value).toBe("light");
		store.systemTheme.value = "dark";
		expect(store.resolvedTheme.value).toBe("dark");
		store.toggleTheme();
		expect(store.theme.value).toBe("light");
		expect(store.resolvedTheme.value).toBe("light");
		store.toggleTheme();
		expect(store.theme.value).toBe("dark");
	});
});

describe("settings", () => {
	const settings: Settings = {
		version: 1,
		view: "table",
		theme: "dark",
		fields: { show: ["title"], search: ["host"], filter: ["room"] },
		filters: {
			languages: { en: false, de: true, other: false },
			types: { ...ALL_TYPES, other: false },
			facets: { room: ["access"], track: ["Science"] },
			showFinished: true,
		},
		languagesChosen: true,
		saved: [german.id, talk.id],
	};

	test("come back as they were applied, in one step", () => {
		const count = updates(store.currentSettings, () =>
			store.applySettings(settings),
		);
		expect(store.currentSettings()).toEqual(settings);
		expect(store.savedSessions.value).toEqual([talk, german]);
		expect(count).toBe(1);
	});

	test("hold the stored choices, not only the active ones", () => {
		store.applySettings(settings);
		store.toggleFieldUse("filter", "room");
		expect(store.currentSettings()).toEqual({
			...settings,
			fields: { ...settings.fields, filter: [] },
		});
	});
});
