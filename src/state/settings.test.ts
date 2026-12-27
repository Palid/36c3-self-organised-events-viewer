import { describe, expect, test } from "bun:test";
import { DEFAULT_FIELDS, FIELDS } from "../core/fields";
import { DEFAULT_FILTERS } from "../core/query";
import type { Settings } from "../core/types";
import {
	parseSettings,
	SETTINGS_KEY,
	serializeSettings,
	sharedSaved,
} from "./settings";

const fallback: Settings = {
	version: 1,
	view: "list",
	theme: null,
	fields: DEFAULT_FIELDS,
	filters: DEFAULT_FILTERS,
	saved: [],
};

const changed: Settings = {
	version: 1,
	view: "table",
	theme: "dark",
	fields: { show: ["title"], search: ["speakers"], filter: ["host"] },
	filters: {
		languages: { en: false, de: true, other: false },
		types: { official: false, assembly: false, sos: false, other: false },
		facets: { room: ["Saal 1"], track: [] },
		showFinished: true,
	},
	saved: ["a", "b"],
};

const parse = (value: unknown): Settings =>
	parseSettings(JSON.stringify(value), fallback);

const partial = (parts: object): Settings => parse({ version: 1, ...parts });

test("the storage key stays the same between releases", () => {
	expect(SETTINGS_KEY).toBe("sessions-settings");
});

describe("reading back", () => {
	test("returns what was written", () => {
		expect(parseSettings(serializeSettings(changed), fallback)).toEqual(
			changed,
		);
	});

	test.each(["list", "table", "plan"] as const)("keeps the %s view", (view) => {
		expect(
			parseSettings(JSON.stringify({ version: 1, view }), changed).view,
		).toBe(view);
	});

	test.each(["light", "dark", null] as const)("keeps the theme %p", (theme) => {
		expect(
			parseSettings(JSON.stringify({ version: 1, theme }), changed).theme,
		).toBe(theme);
	});

	test("keeps every field", () => {
		const keys = FIELDS.map((field) => field.key);
		const fields = { show: keys, search: keys, filter: keys };
		expect(partial({ fields }).fields).toEqual(fields);
	});

	test("keeps the choices of every facet", () => {
		const facets = Object.fromEntries(
			[
				"date",
				"duration",
				"room",
				"speakers",
				"track",
				"recording",
				"interpretations",
				"format",
				"host",
			].map((key) => [key, ["x"]]),
		);
		expect(partial({ filters: { facets } }).filters.facets).toEqual(facets);
	});
});

describe("falls back", () => {
	test("when nothing is stored", () => {
		expect(parseSettings(null, changed)).toBe(changed);
	});

	test.each(["", "{", "dark"])("when the text %p is not JSON", (raw) => {
		expect(parseSettings(raw, changed)).toBe(changed);
	});

	test.each([
		["null", null],
		["a number", 1],
		["a list", []],
		["without a version", { view: "table" }],
		["from another version", { version: 2, view: "table" }],
	])("when the value is %s", (_, value) => {
		expect(parse(value)).toBe(fallback);
	});
});

const replaced = (
	source: object,
	[key = "", ...rest]: string[],
	value: unknown,
): object => ({
	...source,
	[key]: rest.length
		? replaced(Reflect.get(source, key) as object, rest, value)
		: value,
});

const at = (source: object, path: string[]): unknown =>
	path.reduce<unknown>((part, key) => Reflect.get(part as object, key), source);

describe("a malformed part takes the fallback's part and keeps the rest", () => {
	test.each([
		["view", "grid"],
		["theme", "blue"],
		["fields", "title"],
		["fields", null],
		["fields.show", "title"],
		["fields.search", [1]],
		["fields.filter", null],
		["filters", null],
		["filters", "none"],
		["filters.languages", "en"],
		["filters.languages.en", "yes"],
		["filters.languages.de", 0],
		["filters.languages.other", null],
		["filters.types", 1],
		["filters.types.official", "no"],
		["filters.types.assembly", 1],
		["filters.types.sos", 0],
		["filters.types.other", null],
		["filters.facets", "Saal 1"],
		["filters.showFinished", "no"],
		["saved", "a"],
		["saved", null],
	])("when %s is %p", (name, value) => {
		const path = name.split(".");
		expect(parse(replaced(changed, path, value))).toEqual(
			replaced(changed, path, at(fallback, path)) as Settings,
		);
	});

	test("when one facet is not a list of texts", () => {
		const facets = { room: "Saal 1", track: ["Science"] };
		expect(partial({ filters: { facets } }).filters.facets).toEqual({
			room: [],
			track: ["Science"],
		});
	});

	test("when some saved entries are not texts", () => {
		const saved = ["a", null, 1, {}, ["b"], "c"];
		expect(partial({ saved }).saved).toEqual(["a", "c"]);
	});
});

describe("a missing part takes the fallback's part", () => {
	const read = (parts: object): Settings =>
		parseSettings(JSON.stringify({ version: 1, ...parts }), changed);

	test("at the top", () => {
		expect(read({})).toEqual(changed);
	});

	test("inside the fields", () => {
		expect(read({ fields: { show: ["room"] } }).fields).toEqual({
			...changed.fields,
			show: ["room"],
		});
	});

	test("inside the filters", () => {
		expect(read({ filters: { showFinished: false } }).filters).toEqual({
			...changed.filters,
			showFinished: false,
		});
	});

	test("inside the languages and types", () => {
		const { filters } = read({
			filters: { languages: { en: true }, types: { sos: true } },
		});
		expect(filters.languages).toEqual({ en: true, de: true, other: false });
		expect(filters.types).toEqual({ ...changed.filters.types, sos: true });
	});
});

describe("unknown keys", () => {
	test("are dropped from the fields, and so are repeats", () => {
		const keys = ["room", "speaker", "room", "constructor"];
		expect(
			partial({ fields: { show: keys, search: keys, filter: keys } }).fields,
		).toEqual({ show: ["room"], search: ["room"], filter: ["room"] });
	});

	test("are dropped from the facets, as are fields without a facet", () => {
		const facets = {
			floor: ["1"],
			title: ["x"],
			type: ["Official"],
			language: ["en"],
			room: ["Saal 1"],
		};
		expect(partial({ filters: { facets } }).filters.facets).toEqual({
			room: ["Saal 1"],
		});
	});

	test("are dropped everywhere else", () => {
		const settings = partial({
			extra: 1,
			filters: { types: { workshop: true }, extra: 1 },
		});
		expect(settings).toEqual(fallback);
	});
});

describe("saved sessions shared with another tab", () => {
	const holding = (saved: unknown): string =>
		JSON.stringify({ ...fallback, saved });

	test.each([
		["added", ["a", "b", "c"]],
		["removed", ["a"]],
		["all removed", []],
		["swapped", ["a", "c"]],
	])("takes the stored list when sessions were %s", (_, saved) => {
		expect(sharedSaved(holding(saved), changed)).toEqual(saved);
	});

	test("keeps its own list when the stored one has the same sessions", () => {
		expect(sharedSaved(holding(["b", "a", "b"]), changed)).toBe(changed.saved);
	});

	test.each([
		null,
		"{",
		JSON.stringify({ version: 2, saved: ["c"] }),
		holding("c"),
	])("keeps its own list when %p is stored", (raw) => {
		expect(sharedSaved(raw, changed)).toBe(changed.saved);
	});
});
