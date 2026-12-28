import { describe, expect, it } from "bun:test";
import { fieldByKey } from "./fields";
import { BY_TIME, type Sort } from "./query";
import {
	ariaSort,
	cellText,
	cellTitle,
	sortNote,
	startRepeats,
	TABLE_CHROME,
	tableColumns,
	tableMinWidth,
} from "./table";
import type { Session } from "./types";

const at = (time: string) => new Date(`2026-12-27T${time}:00+01:00`);
const now = at("12:05");
const bare: Session = {
	id: "bare",
	title: "Bare",
	start: at("11:50"),
	minutes: 40,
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
const make = (over: Partial<Session>): Session => ({ ...bare, ...over });
const up: Sort = { key: "room", direction: 1 };
const down: Sort = { key: "room", direction: -1 };

describe("tableColumns", () => {
	const show = ["title", "date", "description", "room"];
	const keys = (detailsOpen: boolean, width: number, chosen = show) =>
		tableColumns(chosen, detailsOpen, width).map((f) => f.key);

	it("keeps every chosen column while the details are closed", () => {
		expect(keys(false, 0)).toEqual(["date", "title", "room", "description"]);
	});

	it("keeps the columns that fit beside the margins when they are open", () => {
		expect(keys(true, TABLE_CHROME + 546)).toEqual(["date", "title", "room"]);
		expect(keys(true, TABLE_CHROME + 545)).toEqual(["date", "title"]);
	});

	it("never drops the start or the title for lack of width", () => {
		expect(keys(true, TABLE_CHROME + 395)).toEqual(["date", "title"]);
		expect(keys(true, 0)).toEqual(["date", "title"]);
	});

	it("does not bring back a start or title that is switched off", () => {
		expect(keys(true, 0, ["title", "language"])).toEqual(["title"]);
		expect(keys(true, 0, ["date", "room"])).toEqual(["date"]);
		expect(keys(true, 0, ["room", "type"])).toEqual(["room"]);
	});
});

describe("tableMinWidth", () => {
	const minWidth = (...keys: string[]) => tableMinWidth(keys.map(fieldByKey));

	it("adds the columns to the margins", () => {
		expect(tableMinWidth([])).toBe(104);
		expect(minWidth("date", "title", "room")).toBe(650);
		expect(minWidth("title", "room")).toBe(554);
		expect(minWidth("date", "room")).toBe(350);
	});

	it("lets the title give way when only the start is beside it", () => {
		expect(minWidth("date", "title")).toBe(200);
		expect(minWidth("title")).toBe(104);
	});
});

describe("sorting marks", () => {
	it("marks only the sorted column, by direction", () => {
		expect(ariaSort(up, "room")).toBe("ascending");
		expect(ariaSort(down, "room")).toBe("descending");
		expect(ariaSort(down, "date")).toBe("none");
	});

	it("names the sorted column", () => {
		expect(sortNote(up)).toBe("Sorted by room");
		expect(sortNote({ key: "host", direction: -1 })).toBe("Sorted by host");
	});
});

describe("startRepeats", () => {
	const rows = [bare, make({}), make({ start: at("12:00") })];

	it("is true for the same start as the row before, in time order", () => {
		expect(rows.map((_, i) => startRepeats(rows, i, BY_TIME))).toEqual([
			false,
			true,
			false,
		]);
		expect(startRepeats(rows, 1, { key: "date", direction: -1 })).toBe(true);
	});

	it("is false in any other order", () => {
		expect(startRepeats(rows, 1, up)).toBe(false);
	});

	it("is false where there is no row", () => {
		expect(startRepeats(rows, rows.length, BY_TIME)).toBe(false);
	});
});

describe("cellText", () => {
	it("names the day of a start on another day", () => {
		const date = fieldByKey("date");
		expect(cellText(date, bare)).toBe("11:50");
		expect(cellText(date, bare, 1)).toBe("11:50");
		expect(cellText(date, bare, 2)).toBe("Sun 11:50");
	});

	it("is the cell in every other column", () => {
		expect(cellText(fieldByKey("room"), bare, 2)).toBe("x");
	});
});

describe("cellTitle", () => {
	const duration = fieldByKey("duration");

	it("adds the time left to the length of a live session", () => {
		expect(cellTitle(duration, bare, now)).toBe("40 min, 25 min left");
	});

	it("gives the end of a live session with more than an hour left", () => {
		expect(cellTitle(duration, make({ minutes: 120 }), now)).toBe(
			"2 h, until 13:50",
		);
	});

	it("is the cell before and after the session", () => {
		expect(cellTitle(duration, bare, at("11:00"))).toBe("40 min");
		expect(cellTitle(duration, bare, at("13:00"))).toBe("40 min");
	});

	it("is the cell in every other column", () => {
		expect(cellTitle(fieldByKey("room"), bare, now)).toBe("x");
	});

	it("gives the start and the end of a session from another day", () => {
		const date = fieldByKey("date");
		expect(cellTitle(date, bare, now)).toBe("11:50");
		expect(cellTitle(date, bare, now, 2)).toBe("Day 1, Sun 11:50 to 12:30");
	});
});
