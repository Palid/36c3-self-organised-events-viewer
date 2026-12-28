import { describe, expect, it } from "bun:test";
import { DEFAULT_FIELDS, FIELDS, fieldByKey, toggleField } from "./fields";
import { DEFAULT_FILTERS, NO_FILTERS } from "./query";
import {
	facetSummary,
	fieldRows,
	fieldsMoved,
	filtersDirty,
	languageCounts,
	matchingOptions,
	scopeLabel,
	typeCounts,
} from "./summaries";
import type { Filters, Session } from "./types";

const bare: Session = {
	id: "bare",
	title: "Bare",
	start: new Date("2026-12-27T12:10:00+01:00"),
	minutes: 40,
	day: 1,
	room: "",
	type: "sos",
	languages: [],
	speakers: [],
	recorded: null,
	interpretations: [],
	format: "",
	url: "https://example.org/bare",
};
const make = (over: Partial<Session>): Session => ({ ...bare, ...over });
const some = (...keys: string[]) => keys.map(fieldByKey);
const filtered = (over: Partial<Filters>): Filters => ({
	...DEFAULT_FILTERS,
	...over,
});

describe("facetSummary", () => {
	const upper = (value: string) => value.toUpperCase();

	it("says Any while nothing is chosen", () => {
		expect(facetSummary([], upper)).toEqual({ text: "Any", set: false });
	});

	it("names a single choice by its label", () => {
		expect(facetSummary(["en"], upper)).toEqual({ text: "EN", set: true });
	});

	it("counts several choices", () => {
		expect(facetSummary(["a", "b", "c"], upper)).toEqual({
			text: "3 chosen",
			set: true,
		});
	});
});

describe("scopeLabel", () => {
	const available = some("title", "room", "speakers", "host");

	it("says all fields when every available one is searched", () => {
		expect(
			scopeLabel(["host", "speakers", "room", "title", "track"], available),
		).toBe("In all fields");
	});

	it("names the only searched field in lower case", () => {
		expect(scopeLabel(["host"], available)).toBe("In host");
	});

	it("counts only the searched fields that are available", () => {
		expect(scopeLabel(["title", "room", "track"], available)).toBe(
			"In 2 fields",
		);
		expect(scopeLabel(["track"], available)).toBe("In 0 fields");
	});
});

describe("filtersDirty", () => {
	const keys = ["type", "language", "room"];
	const start = DEFAULT_FILTERS.languages;

	it("is clean with the defaults and with emptied choices", () => {
		expect(filtersDirty(DEFAULT_FILTERS, keys, start)).toBe(false);
		expect(filtersDirty(filtered({ facets: { room: [] } }), keys, start)).toBe(
			false,
		);
	});

	it("notices finished sessions being shown", () => {
		expect(filtersDirty(filtered({ showFinished: true }), keys, start)).toBe(
			true,
		);
	});

	it("notices a choice only in an active filter", () => {
		const chosen = filtered({ facets: { room: ["fork"] } });
		expect(filtersDirty(chosen, keys, start)).toBe(true);
		expect(filtersDirty(chosen, ["type"], start)).toBe(false);
	});

	it("notices a type switched off", () => {
		const types = { ...DEFAULT_FILTERS.types, other: false };
		expect(filtersDirty(filtered({ types }), keys, start)).toBe(true);
	});

	it("notices languages other than the ones at the start", () => {
		expect(filtersDirty(NO_FILTERS, keys, start)).toBe(true);
		const languages = { ...DEFAULT_FILTERS.languages, en: false };
		expect(filtersDirty(filtered({ languages }), keys, start)).toBe(true);
		expect(filtersDirty(NO_FILTERS, keys, NO_FILTERS.languages)).toBe(false);
	});
});

describe("fieldsMoved", () => {
	it("is still with the defaults in any order", () => {
		const reordered = toggleField(
			toggleField(DEFAULT_FIELDS, "show", "date"),
			"show",
			"date",
		);
		expect(fieldsMoved(DEFAULT_FIELDS, FIELDS)).toBe(false);
		expect(fieldsMoved(reordered, FIELDS)).toBe(false);
	});

	it.each(["show", "search", "filter"] as const)(
		"notices a field added to or taken from %s",
		(use) => {
			expect(
				fieldsMoved(toggleField(DEFAULT_FIELDS, use, "format"), FIELDS),
			).toBe(true);
			expect(
				fieldsMoved(toggleField(DEFAULT_FIELDS, use, "room"), FIELDS),
			).toBe(true);
		},
	);

	it("ignores a change to a field that is not available", () => {
		const changed = toggleField(DEFAULT_FIELDS, "show", "host");
		expect(fieldsMoved(changed, some("title", "room"))).toBe(false);
	});

	it("compares the active forms, where an empty list means the title", () => {
		const titleOnly = { show: [], search: [], filter: [] };
		expect(fieldsMoved(titleOnly, some("title"))).toBe(false);
	});
});

describe("counts", () => {
	const pool = [
		make({ languages: ["en", "de"], type: "official" }),
		make({ languages: ["en"], type: "assembly" }),
		make({ languages: ["en", "fr"], type: "assembly" }),
		make({ languages: [], type: "sos" }),
		make({ languages: ["de"], type: "sos" }),
		make({ languages: ["de"], type: "sos" }),
		make({ languages: ["de"], type: "other" }),
	];

	it("counts a session under each of its language groups", () => {
		expect(languageCounts(pool)).toEqual({ en: 3, de: 4, other: 2 });
	});

	it("counts each type", () => {
		expect(typeCounts(pool)).toEqual({
			official: 1,
			assembly: 2,
			sos: 3,
			other: 1,
		});
	});
});

describe("matchingOptions", () => {
	const options = [
		{ label: "Fork", count: 2 },
		{ label: "SoS Lecture", count: 1 },
	];

	it("keeps options whose label holds the text, ignoring case", () => {
		expect(matchingOptions(options, "lECT")).toEqual(options.slice(1));
		expect(matchingOptions(options, " FOR ")).toEqual(options.slice(0, 1));
		expect(matchingOptions(options, "hall")).toEqual([]);
	});

	it("keeps everything while nothing is typed", () => {
		expect(matchingOptions(options, "  ")).toEqual(options);
	});
});

describe("fieldRows", () => {
	const available = some("title", "subtitle", "language", "host");
	const state = {
		show: ["title"],
		search: ["subtitle"],
		filter: ["language"],
	};

	it("splits the fields into two named groups", () => {
		expect(
			fieldRows(available, state, []).map((group) => [
				group.name,
				group.rows.map((r) => r.key),
			]),
		).toEqual([
			["Session", ["title", "subtitle"]],
			["More fields", ["language", "host"]],
		]);
	});

	it("says what each field is used for and names its checkboxes", () => {
		const [main, more] = fieldRows(available, state, []);
		expect(main?.rows[0]).toEqual({
			key: "title",
			label: "Title",
			note: "",
			show: true,
			search: false,
			filter: false,
			canSearch: true,
			canFilter: false,
			showName: "Title as a table column",
			searchName: "Search in Title",
			filterName: "Filter by Title",
		});
		expect(main?.rows[1]).toMatchObject({ show: false, search: true });
		expect(more?.rows[0]).toMatchObject({ filter: true, canFilter: true });
	});

	it("notes a field that no session of the day fills", () => {
		const notes = fieldRows(available, state, [bare]).flatMap((group) =>
			group.rows.map((r) => r.note),
		);
		expect(notes[0]).toBe("");
		expect(notes[3]).toBe("empty today");
	});
});
