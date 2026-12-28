import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import {
	activeFieldState,
	availableFields,
	DEFAULT_FIELDS,
	detailOf,
	emptyToday,
	FIELDS,
	fieldByKey,
	fieldNoun,
	searchTextOf,
	sortValueOf,
	TABLE_ORDER,
	toggleField,
	visibleColumns,
} from "./fields";
import type { Payload, Session } from "./types";
import { reviveSchedule } from "./wire";

const { sessions, tracks } = reviveSchedule(sample as Payload);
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
const keysOf = (fields: { key: string }[]) => fields.map((f) => f.key);
const cell = (key: string, s: Session) => fieldByKey(key).cell(s);
const values = (key: string, s: Session) => fieldByKey(key).values?.(s);

describe("the list of fields", () => {
	it("names every field in order, the lesser ones under More fields", () => {
		expect(FIELDS.map((f) => [f.key, f.label, f.more ?? false])).toEqual([
			["title", "Title", false],
			["date", "Date", false],
			["type", "Type", false],
			["duration", "Duration", false],
			["room", "Room", false],
			["subtitle", "Subtitle", false],
			["description", "Description", false],
			["language", "Language", true],
			["speakers", "Speakers", true],
			["track", "Track", true],
			["recording", "Recording", true],
			["interpretations", "Translated into", true],
			["format", "Format", true],
			["host", "Hosted by", true],
			["overlap", "Overpap", false],
		]);
	});

	it("has a noun for every field", () => {
		expect(FIELDS.map(fieldNoun)).toEqual([
			"title",
			"date",
			"type",
			"duration",
			"room",
			"subtitle",
			"description",
			"language",
			"speakers",
			"track",
			"recording",
			"translation",
			"format",
			"host",
			"overpap",
		]);
	});

	it("shows only the language in the details headline", () => {
		expect(keysOf(FIELDS.filter((f) => f.inHeadline))).toEqual(["language"]);
	});

	it("gives the type and the language their own filter sections", () => {
		expect(
			FIELDS.filter((f) => f.ownSection).map((f) => [f.key, f.ownSection]),
		).toEqual([
			["type", "types"],
			["language", "languages"],
		]);
	});

	it("has usable defaults", () => {
		for (const list of Object.values(DEFAULT_FIELDS)) {
			expect(list).not.toBeEmpty();
			expect(keysOf(FIELDS)).toEqual(expect.arrayContaining(list));
		}
		expect(DEFAULT_FIELDS.filter.every((key) => fieldByKey(key).values)).toBe(
			true,
		);
	});

	it("puts the start time first in the table", () => {
		expect(keysOf(TABLE_ORDER).slice(0, 3)).toEqual(["date", "title", "type"]);
		expect(TABLE_ORDER).toHaveLength(FIELDS.length);
	});

	it("rejects an unknown key", () => {
		expect(() => fieldByKey("tags")).toThrow("Unknown field: tags");
	});
});

describe("cells and values", () => {
	it("leaves cells and values empty when the session has none", () => {
		for (const key of [
			"room",
			"language",
			"speakers",
			"track",
			"interpretations",
			"host",
		]) {
			expect([key, cell(key, bare), values(key, bare)]).toEqual([key, "", []]);
		}
		expect(["subtitle", "description"].map((key) => cell(key, bare))).toEqual([
			"",
			"",
		]);
	});

	it("shows what the session has", () => {
		const s = make({
			subtitle: "Sub",
			description: "**Te**xt",
			room: "fork",
			speakers: ["A", "B"],
			track: "Hardware",
			interpretations: ["de", "fr"],
			format: "Workshop",
			host: "Chaos Zone",
		});
		expect(FIELDS.map((f) => f.cell(s))).toEqual([
			"Bare",
			"12:10",
			"Self-organized",
			"40 min",
			"fork",
			"Sub",
			"Text",
			"",
			"A, B",
			"Hardware",
			"",
			"German, French",
			"Workshop",
			"Chaos Zone",
			"",
		]);
		expect(FIELDS.map((f) => f.values?.(s))).toEqual([
			undefined,
			["12:00 to 15:00"],
			["Self-organized"],
			["31 to 60 min"],
			["fork"],
			undefined,
			undefined,
			[],
			["A", "B"],
			["Hardware"],
			["Not stated"],
			["de", "fr"],
			["Workshop"],
			["Chaos Zone"],
			["No overpap"],
		]);
	});

	it("shows the shorter of two texts and searches both", () => {
		const s = make({ description: "A longer text", abstract: "Abstract" });
		expect(cell("description", s)).toBe("Abstract");
		expect(searchTextOf(fieldByKey("description"), s)).toBe(
			"A longer text\nAbstract",
		);
		expect(searchTextOf(fieldByKey("description"), bare)).not.toMatch(/\S/);
	});

	it("names each type", () => {
		expect(
			(["official", "assembly", "sos", "other"] as const).map((type) =>
				cell("type", make({ type })),
			),
		).toEqual(["Official", "Assembly", "Self-organized", "Other"]);
	});

	it("sorts starts into parts of the day, the night with the evening", () => {
		const part = (time: string) =>
			values("date", make({ start: new Date(`2026-12-28T${time}:00+01:00`) }));
		expect(
			["00:15", "05:59", "06:00", "11:59", "12:00", "15:00", "18:00"].flatMap(
				part,
			),
		).toEqual([
			"After 18:00",
			"After 18:00",
			"Before 12:00",
			"Before 12:00",
			"12:00 to 15:00",
			"15:00 to 18:00",
			"After 18:00",
		]);
	});

	it("sorts lengths into four steps", () => {
		expect(
			[30, 31, 60, 61, 120, 121].flatMap((minutes) =>
				values("duration", make({ minutes })),
			),
		).toEqual([
			"Up to 30 min",
			"31 to 60 min",
			"31 to 60 min",
			"61 min to 2 h",
			"61 min to 2 h",
			"Over 2 h",
		]);
	});

	it("shows a length of more than a day in days", () => {
		expect(
			[1439, 1440, 1800, 4800].map((minutes) =>
				fieldByKey("duration").cell(make({ minutes })),
			),
		).toEqual(["23 h 59 min", "1 day", "1 day 6 h", "3 days 8 h"]);
	});

	it("shows languages as codes and finds and labels them by name", () => {
		const field = fieldByKey("language");
		const s = make({ languages: ["en", "de"] });
		expect(field.cell(s)).toBe("EN DE");
		expect(field.values?.(s)).toEqual(["en", "de"]);
		expect(searchTextOf(field, s)).toBe("English German");
		expect(field.optionLabel?.("de")).toBe("German");
		expect(fieldByKey("interpretations").optionLabel?.("fr")).toBe("French");
	});

	it("says in the details what a recording means for the visitor", () => {
		const field = fieldByKey("recording");
		const states = [true, false, null].map((recorded) => make({ recorded }));
		expect(states.map((s) => field.cell(s))).toEqual([
			"Recorded",
			"Not recorded",
			"",
		]);
		expect(states.flatMap((s) => field.values?.(s) ?? [])).toEqual([
			"Recorded",
			"Not recorded",
			"Not stated",
		]);
		expect(states.map((s) => detailOf(field, s))).toEqual([
			"Recorded, watch it later",
			"Not recorded, be there",
			"",
		]);
		expect(detailOf(fieldByKey("title"), bare)).toBe("Bare");
	});

	it("searches the day and sorts by the real value", () => {
		expect(searchTextOf(fieldByKey("date"), bare)).toBe(
			"Day 1 Sunday 27 December 12:10",
		);
		expect(searchTextOf(fieldByKey("title"), bare)).toBe("Bare");
		expect(sortValueOf(fieldByKey("date"), bare)).toBe(bare.start.getTime());
		expect(sortValueOf(fieldByKey("duration"), bare)).toBe(40);
		expect(sortValueOf(fieldByKey("title"), bare)).toBe("bare");
	});
});

describe("option order and swatches", () => {
	const context = { tracks };

	it("lists parts of the day, lengths, recordings and formats in a fixed order", () => {
		expect(
			["date", "duration", "recording", "format"].map(
				(key) => fieldByKey(key).options,
			),
		).toEqual([
			["Before 12:00", "12:00 to 15:00", "15:00 to 18:00", "After 18:00"],
			["Up to 30 min", "31 to 60 min", "61 min to 2 h", "Over 2 h"],
			["Recorded", "Not recorded", "Not stated"],
			["Talk", "Workshop", "Concert", "Ceremony", "Other"],
		]);
	});

	it("lists the main halls first, then the other rooms by name", () => {
		expect(
			fieldByKey("room").orderOptions?.(
				[
					"komonin",
					"modify",
					"inspect",
					"Art space",
					"fork",
					"distribute",
					"access",
				],
				context,
			),
		).toEqual([
			"access",
			"distribute",
			"fork",
			"inspect",
			"modify",
			"Art space",
			"komonin",
		]);
	});

	it("lists tracks in the order of the schedule, unknown ones last", () => {
		expect(
			fieldByKey("track").orderOptions?.(
				["Live", "Science", "DJ Set", "Hardware"],
				context,
			),
		).toEqual(["Hardware", "Science", "DJ Set", "Live"]);
	});

	it("gives a track the colour of its slug", () => {
		const swatch = fieldByKey("track").swatch;
		expect(swatch?.("Art, Culture and Beauty", context)).toBe("track-art");
		expect(swatch?.("Unknown", context)).toBe("");
		expect(
			swatch?.("Poetry", { tracks: [{ slug: "poetry", name: "Poetry" }] }),
		).toBe("");
		expect(
			swatch?.("Building", {
				tracks: [{ slug: "constructor", name: "Building" }],
			}),
		).toBe("");
	});
});

describe("fields the feed fills", () => {
	it("hides fields that are empty in every session", () => {
		const keys = keysOf(availableFields(sessions));
		expect(keys).toEqual([
			"title",
			"date",
			"type",
			"duration",
			"room",
			"description",
			"language",
			"speakers",
			"track",
			"recording",
			"format",
			"overlap",
		]);
	});

	it("brings a field back as soon as one session has a value", () => {
		expect(
			keysOf(availableFields([bare, make({ host: "Chaos Zone" })])),
		).toContain("host");
	});

	it("always keeps the title", () => {
		expect(keysOf(availableFields([make({ title: "" })]))).toEqual([
			"title",
			"date",
			"type",
			"duration",
			"overlap",
		]);
	});

	it("offers every field before there are sessions", () => {
		expect(availableFields([])).toEqual(FIELDS);
	});

	it("notices a field that is empty on one day", () => {
		const host = fieldByKey("host");
		expect(emptyToday(host, [bare])).toBe(true);
		expect(emptyToday(host, [bare, make({ host: "Chaos Zone" })])).toBe(false);
		expect(emptyToday(host, [])).toBe(false);
	});
});

describe("activeFieldState", () => {
	const available = ["title", "room", "description"].map(fieldByKey);

	it("keeps available fields, and only filters that have values", () => {
		expect(
			activeFieldState(
				{
					show: ["host", "room", "title"],
					search: ["description", "track"],
					filter: ["room", "description", "host"],
				},
				available,
			),
		).toEqual({
			show: ["room", "title"],
			search: ["description"],
			filter: ["room"],
		});
	});

	it("falls back to the title for the table and the search", () => {
		expect(
			activeFieldState(
				{ show: ["host"], search: ["track"], filter: ["host"] },
				available,
			),
		).toEqual({ show: ["title"], search: ["title"], filter: [] });
	});
});

describe("choosing fields", () => {
	it("never empties the table or the search", () => {
		const one = { show: ["title"], search: ["title"], filter: ["room"] };
		expect(toggleField(one, "show", "title")).toBe(one);
		expect(toggleField(one, "search", "title")).toBe(one);
		expect(toggleField(one, "filter", "room").filter).toEqual([]);
	});

	it("adds and removes one field and leaves the other uses alone", () => {
		const more = toggleField(DEFAULT_FIELDS, "show", "host");
		expect(more).toEqual({
			...DEFAULT_FIELDS,
			show: [...DEFAULT_FIELDS.show, "host"],
		});
		expect(toggleField(more, "show", "host")).toEqual(DEFAULT_FIELDS);
	});
});

describe("visibleColumns", () => {
	it("drops the least useful columns when space is short", () => {
		expect(keysOf(visibleColumns(DEFAULT_FIELDS.show))).toEqual([
			"date",
			"title",
			"type",
			"duration",
			"room",
			"description",
			"overlap",
		]);
		expect(keysOf(visibleColumns(DEFAULT_FIELDS.show, 680))).toEqual([
			"date",
			"title",
			"room",
		]);
	});

	it("fills the width exactly and keeps one column in any case", () => {
		expect(keysOf(visibleColumns(["title", "date"], 396))).toEqual([
			"date",
			"title",
		]);
		expect(keysOf(visibleColumns(["title", "date"], 395))).toEqual(["title"]);
		expect(keysOf(visibleColumns(["title", "date"], 0))).toEqual(["title"]);
	});
});
