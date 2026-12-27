import { describe, expect, it } from "bun:test";
import { fieldByKey } from "./fields";
import { BY_TIME, type Sort } from "./query";
import {
	ariaSort,
	cellTitle,
	sortArrow,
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
	const keys = (detailsOpen: boolean, width: number) =>
		tableColumns(show, detailsOpen, width).map((f) => f.key);

	it("keeps every chosen column while the details are closed", () => {
		expect(keys(false, 0)).toEqual(["date", "title", "room", "description"]);
	});

	it("keeps the columns that fit beside the margins when they are open", () => {
		expect(keys(true, TABLE_CHROME + 546)).toEqual(["date", "title", "room"]);
		expect(keys(true, TABLE_CHROME + 545)).toEqual(["date", "title"]);
	});
});

describe("tableMinWidth", () => {
	it("adds the columns to the margins", () => {
		expect(tableMinWidth([])).toBe(104);
		expect(tableMinWidth([fieldByKey("date"), fieldByKey("title")])).toBe(500);
	});
});

describe("sorting marks", () => {
	it("marks only the sorted column, by direction", () => {
		expect([ariaSort(up, "room"), sortArrow(up, "room")]).toEqual([
			"ascending",
			"↑",
		]);
		expect([ariaSort(down, "room"), sortArrow(down, "room")]).toEqual([
			"descending",
			"↓",
		]);
		expect([ariaSort(down, "date"), sortArrow(down, "date")]).toEqual([
			"none",
			"",
		]);
	});

	it("names the sorted column", () => {
		expect(sortNote(up)).toBe("Sorted by room");
		expect(sortNote({ key: "host", direction: -1 })).toBe(
			"Sorted by hosted by",
		);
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
});
