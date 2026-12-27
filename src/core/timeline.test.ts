import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import { layoutTimeline, nowOffset, timelineRooms } from "./timeline";
import type { Payload, Session } from "./types";
import { reviveSchedule } from "./wire";

const { sessions } = reviveSchedule(sample as Payload);
const [first] = sessions;
if (!first) throw new Error("The sample has no sessions");
const at = (time: string, minutes: number, room = "x"): Session => ({
	...first,
	id: `${room} ${time}`,
	room,
	start: new Date(`2026-12-${time}:00+01:00`),
	minutes,
});

describe("timelineRooms", () => {
	it("uses the main halls unless rooms are chosen", () => {
		expect(timelineRooms([])).toEqual([
			"access",
			"distribute",
			"fork",
			"inspect",
			"modify",
		]);
		expect(timelineRooms(["komonin"])).toEqual(["komonin"]);
	});

	it("puts the main halls first in their own order, then the others by name", () => {
		const chosen = ["komonin", "modify", "Bar", "access"];
		expect(timelineRooms(chosen)).toEqual([
			"access",
			"modify",
			"Bar",
			"komonin",
		]);
		expect(chosen).toEqual(["komonin", "modify", "Bar", "access"]);
	});
});

describe("layoutTimeline", () => {
	it("places a talk by start and length", () => {
		// distribute, 11:35, 40 min; the grid starts at 11:00
		const block = layoutTimeline(sessions, timelineRooms([])).rooms[1]
			?.blocks[0];
		expect([block?.top, block?.height, block?.lanes]).toEqual([140, 156, 1]);
	});

	it("sets overlapping sessions side by side and runs past midnight", () => {
		const grid = layoutTimeline(
			[at("28T00:15", 90), at("27T22:30", 60), at("27T22:00", 60)],
			["x"],
		);
		expect(grid.rooms[0]?.blocks.map((b) => [b.lane, b.lanes])).toEqual([
			[0, 2],
			[1, 2],
			[0, 1],
		]);
		expect(grid.marks.at(-1)?.label).toBe("01:30");
	});

	it("reuses a lane as soon as it is free", () => {
		const grid = layoutTimeline(
			[at("27T12:00", 30), at("27T12:00", 120), at("27T12:30", 30)],
			["x"],
		);
		expect(grid.rooms[0]?.blocks.map((b) => [b.lane, b.lanes])).toEqual([
			[0, 2],
			[1, 2],
			[0, 2],
		]);
	});

	it("gives a session the full width when it begins as the others end", () => {
		const grid = layoutTimeline(
			[at("27T12:00", 30), at("27T12:10", 20), at("27T12:30", 30)],
			["x"],
		);
		expect(grid.rooms[0]?.blocks.map((b) => [b.lane, b.lanes])).toEqual([
			[0, 2],
			[1, 2],
			[0, 1],
		]);
	});

	it("runs from the hour before the first start to the hour after the last end", () => {
		const grid = layoutTimeline(
			[at("27T13:10", 60, "y"), at("27T12:20", 30), at("27T09:00", 30, "z")],
			["x", "y"],
		);
		expect(grid.from).toEqual(new Date("2026-12-27T12:00:00+01:00"));
		expect(grid.height).toBe(720);
		expect(grid.marks).toEqual([
			{ label: "12:00", top: 0, full: true },
			{ label: "12:30", top: 120, full: false },
			{ label: "13:00", top: 240, full: true },
			{ label: "13:30", top: 360, full: false },
			{ label: "14:00", top: 480, full: true },
			{ label: "14:30", top: 600, full: false },
		]);
		expect(
			grid.rooms.map(({ room, blocks }) => [
				room,
				blocks.map((b) => b.session.id),
			]),
		).toEqual([
			["x", ["x 27T12:20"]],
			["y", ["y 27T13:10"]],
		]);
	});

	it("marks the hours of Hamburg in summer time", () => {
		const summer = {
			...at("27T12:00", 60),
			start: new Date("2026-07-15T12:00:00+02:00"),
		};
		const { marks } = layoutTimeline([summer], ["x"]);
		expect(marks.map(({ label }) => label)).toEqual(["12:00", "12:30"]);
	});

	it("keeps short sessions tall enough to read, at any scale", () => {
		const grid = layoutTimeline(
			[at("27T12:10", 5), at("27T13:00", 60)],
			["x"],
			2,
		);
		expect(grid.pxPerMinute).toBe(2);
		expect(grid.rooms[0]?.blocks.map((b) => [b.top, b.height])).toEqual([
			[20, 24],
			[120, 116],
		]);
	});

	it.each([
		["a day less a minute", 24 * 60 - 1],
		["a day", 24 * 60],
		["30 hours", 30 * 60],
		["80 hours", 80 * 60],
		["the whole congress", 96 * 60],
	])("ends a session of %s with the grid", (_, minutes) => {
		const grid = layoutTimeline(
			[at("27T11:00", minutes), at("27T19:00", 50), at("27T12:00", 60, "y")],
			["x", "y"],
		);
		expect(grid.height).toBe(9 * 240);
		expect(grid.marks.at(-1)?.label).toBe("19:30");
		expect(
			grid.rooms[0]?.blocks.map((b) => [b.top, b.height, b.lane, b.lanes]),
		).toEqual([
			[0, 9 * 240 - 4, 0, 2],
			[8 * 240, 196, 1, 2],
		]);
	});

	it("keeps an hour for a long session that starts last", () => {
		const grid = layoutTimeline(
			[at("27T11:00", 60), at("27T12:15", 80 * 60)],
			["x"],
		);
		expect(grid.height).toBe(3 * 240);
		expect(grid.rooms[0]?.blocks[1]?.height).toBe(105 * 4 - 4);
	});

	it("is empty when no session is in the rooms", () => {
		const grid = layoutTimeline(sessions, ["nowhere"]);
		expect(grid).toEqual({
			rooms: [{ room: "nowhere", blocks: [] }],
			marks: [],
			height: 0,
			from: new Date(0),
			pxPerMinute: 4,
		});
	});
});

describe("nowOffset", () => {
	it("measures from the top of the grid", () => {
		const grid = layoutTimeline(sessions, timelineRooms([]));
		expect(nowOffset(grid, new Date("2026-12-27T12:05:00+01:00"))).toBe(260);
	});
});
