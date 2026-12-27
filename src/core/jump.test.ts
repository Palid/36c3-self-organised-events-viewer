import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import {
	activeJump,
	gridJumps,
	groupJump,
	JUMP_OFFSET,
	jumpLabels,
	jumpMode,
	listJumps,
	rowJumps,
} from "./jump";
import { BY_TIME, groupForList, groupForTable } from "./query";
import { layoutTimeline } from "./timeline";
import type { Payload, Session } from "./types";
import { reviveSchedule } from "./wire";

const [first] = reviveSchedule(sample as Payload).sessions;
if (!first) throw new Error("The sample has no sessions");
const time = (clock: string) => new Date(`2026-12-27T${clock}:00+01:00`);
const at = (clock: string, minutes = 30): Session => ({
	...first,
	id: clock,
	room: "x",
	start: time(clock),
	minutes,
});

const now = time("12:05");
const day = [
	at("10:00"),
	at("12:00"),
	at("12:01"),
	at("13:00"),
	at("13:30"),
	at("15:45"),
];
const listGroups = groupForList(day, now);
const rowGroups = groupForTable(day, now);
const timeline = layoutTimeline([at("12:00"), at("13:30")], ["x"]);
const byRoom = { key: "room", direction: 1 } as const;

describe("jumpMode", () => {
	it("follows the view on the desktop", () => {
		expect(jumpMode("list", "desktop")).toBe("list");
		expect(jumpMode("table", "desktop")).toBe("table");
		expect(jumpMode("plan", "desktop")).toBe("grid");
	});

	it("shows the other two views as condensed rows on the phone", () => {
		expect(jumpMode("list", "phone")).toBe("list");
		expect(jumpMode("table", "phone")).toBe("condensed");
		expect(jumpMode("plan", "phone")).toBe("condensed");
	});

	it("leaves room for what stays at the top of each mode", () => {
		expect(JUMP_OFFSET).toEqual({
			list: 0,
			table: 38,
			condensed: 50,
			grid: 52,
		});
	});
});

describe("list jumps", () => {
	it("names a group by what is on, what is over or its full hour", () => {
		expect(listGroups.map(groupJump)).toEqual([
			"Now",
			"13:00",
			"13:00",
			"15:00",
			"Finished",
		]);
	});

	it("offers each label once", () => {
		expect(listJumps(listGroups)).toEqual([
			"Now",
			"13:00",
			"15:00",
			"Finished",
		]);
	});
});

describe("rowJumps", () => {
	it("marks the first row of each label in time order", () => {
		expect([...rowJumps(rowGroups, now, BY_TIME)]).toEqual([
			["12:00", "Now"],
			["13:00", "13:00"],
			["15:45", "15:00"],
			["10:00", "Finished"],
		]);
	});

	it("keeps marking rows when time runs backwards", () => {
		const latest = { key: "date", direction: -1 } as const;
		expect([...rowJumps(groupForTable(day, now, latest), now, latest)]).toEqual(
			[
				["12:01", "Now"],
				["15:45", "15:00"],
				["13:30", "13:00"],
				["10:00", "Finished"],
			],
		);
	});

	it("marks nothing in any other order", () => {
		expect(rowJumps(rowGroups, now, byRoom).size).toBe(0);
	});
});

describe("gridJumps", () => {
	const hours = ["12:00", "13:00"];

	it("offers every full hour, and now while the grid covers it", () => {
		expect(gridJumps(timeline, now)).toEqual(["Now", ...hours]);
		expect(gridJumps(timeline, time("12:00"))).toEqual(["Now", ...hours]);
		expect(gridJumps(timeline, time("14:00"))).toEqual(["Now", ...hours]);
		expect(gridJumps(timeline, time("11:59"))).toEqual(hours);
		expect(gridJumps(timeline, time("14:01"))).toEqual(hours);
	});

	it("offers an hour once when the grid spans a whole day or more", () => {
		const labels = gridJumps(
			layoutTimeline([at("05:30", 60), at("06:00", 23 * 60 + 59)], ["x"]),
			time("04:00"),
		);
		expect(labels).toHaveLength(24);
		expect(labels.slice(0, 2)).toEqual(["05:00", "06:00"]);
		expect(labels.at(-1)).toBe("04:00");
	});

	it("offers nothing for an empty grid", () => {
		const empty = layoutTimeline([], ["x"]);
		expect(gridJumps(empty, empty.from)).toEqual([]);
	});
});

describe("jumpLabels", () => {
	const source = { listGroups, rowGroups, timeline, now, sort: BY_TIME };

	it("takes the labels from what the mode shows", () => {
		const rows = ["Now", "13:00", "15:00", "Finished"];
		expect(jumpLabels("list", { ...source, rowGroups: [] })).toEqual(rows);
		expect(jumpLabels("table", { ...source, listGroups: [] })).toEqual(rows);
		expect(jumpLabels("condensed", { ...source, listGroups: [] })).toEqual(
			rows,
		);
		expect(jumpLabels("grid", source)).toEqual(["Now", "12:00", "13:00"]);
	});

	it("has none for rows in another order, unlike the list", () => {
		const sorted = { ...source, sort: byRoom };
		expect(jumpLabels("table", sorted)).toEqual([]);
		expect(jumpLabels("list", sorted)).toHaveLength(4);
	});
});

describe("activeJump", () => {
	it("keeps the label scrolled to, else takes the first", () => {
		expect(activeJump(["Now", "13:00"], "13:00")).toBe("13:00");
		expect(activeJump(["Now", "13:00"], "15:00")).toBe("Now");
		expect(activeJump([], "13:00")).toBe("");
	});
});
