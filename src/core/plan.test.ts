import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import { blockView, GUTTER, planWidth, ROOM_WIDTH } from "./plan";
import { type Block, layoutTimeline } from "./timeline";
import type { Payload, Session } from "./types";
import { reviveSchedule } from "./wire";

const { sessions } = reviveSchedule(sample as Payload);
const untracked = sessions.find((s) => !s.trackSlug);
if (!untracked) throw new Error("Every sample session has a track");
const time = (value: string) => new Date(`2026-12-${value}:00+01:00`);
const now = time("27T12:05");
const make = (
	start: string,
	minutes: number,
	extra: Partial<Session> = {},
): Session => ({
	...untracked,
	id: start,
	room: "x",
	type: "official",
	start: time(start),
	minutes,
	...extra,
});
const block = (extra: Partial<Block> = {}): Block => ({
	session: make("27T14:00", 40),
	top: 240,
	height: 156,
	lane: 0,
	lanes: 1,
	...extra,
});
const plain = { dimmed: false, selected: false, overlapping: false };
const overlapping = { ...plain, overlapping: true };
const layout = (...list: Session[]): Block[] =>
	layoutTimeline(list, ["x"]).rooms[0]?.blocks ?? [];

describe("planWidth", () => {
	it("adds a column for each room to the time gutter", () => {
		expect([GUTTER, ROOM_WIDTH]).toEqual([87, 137]);
		expect([0, 1, 5].map((rooms) => planWidth(rooms))).toEqual([87, 224, 772]);
	});
});

describe("blockView", () => {
	it("sits just below its start, as high as the block", () => {
		expect(blockView(block(), now, plain).style).toEqual({
			top: "242px",
			height: "156px",
			left: "0%",
			width: "100%",
		});
	});

	it("shares the room between parallel sessions", () => {
		const styles = layout(
			make("27T12:00", 60),
			make("27T12:00", 60),
			make("27T12:00", 60),
			make("27T12:00", 60),
		).map((b) => blockView(b, now, plain).style);
		expect(styles.map((s) => [s.left, s.width])).toEqual([
			["0%", "25%"],
			["25%", "25%"],
			["50%", "25%"],
			["75%", "25%"],
		]);
	});

	it("shows more as the block grows", () => {
		expect(
			[24, 75, 76, 109, 110, 139, 140, 156, 196, 236].map((height) => {
				const view = blockView(block({ height }), now, plain);
				return [height, view.lines, view.showSpeakers, view.showTrack];
			}),
		).toEqual([
			[24, 1, false, false],
			[75, 1, false, false],
			[76, 2, false, false],
			[109, 3, false, false],
			[110, 2, true, false],
			[139, 4, true, false],
			[140, 3, true, true],
			[156, 4, true, true],
			[196, 6, true, true],
			[236, 6, true, true],
		]);
	});

	it("gives the track line to the overlap, at every height", () => {
		expect(
			[24, 56, 74, 75, 76, 110, 140, 156, 196, 236].map((height) => {
				const view = blockView(block({ height }), now, overlapping);
				return [height, view.lines, view.showTrack, view.overlapInHead];
			}),
		).toEqual([
			[24, 1, false, true],
			[56, 1, false, true],
			[74, 1, false, true],
			[75, 1, false, false],
			[76, 1, false, false],
			[110, 1, false, false],
			[140, 3, false, false],
			[156, 4, false, false],
			[196, 6, false, false],
			[236, 6, false, false],
		]);
		expect(blockView(block(), now, overlapping).className).toBe(
			"plan-block type-official is-overlapping",
		);
		expect(blockView(block(), now, plain).overlapInHead).toBe(false);
	});

	it("takes the colour of the track, else of the type", () => {
		const science = make("27T14:00", 40, { trackSlug: "science" });
		expect(blockView(block({ session: science }), now, plain).className).toBe(
			"plan-block track-science",
		);
		expect(blockView(block(), now, plain).className).toBe(
			"plan-block type-official",
		);
	});

	it("marks finished, filtered and selected blocks", () => {
		const over = block({ session: make("27T11:00", 30) });
		const classes = (b: Block, dimmed: boolean, selected: boolean) =>
			blockView(b, now, { ...plain, dimmed, selected }).className;
		expect(classes(over, false, false)).toBe(
			"plan-block type-official is-past",
		);
		expect(classes(over, true, false)).toBe("plan-block type-official is-dim");
		expect(classes(block(), true, true)).toBe(
			"plan-block type-official is-dim is-selected",
		);
		expect(classes(block(), false, true)).toBe(
			"plan-block type-official is-selected",
		);
	});

	it("names the start and the length, or the time left while live", () => {
		const head = (at: string) =>
			blockView(block({ session: make("27T12:10", 40) }), time(at), plain).head;
		expect(head("27T12:05")).toBe("12:10, 40 min");
		expect(head("27T12:25")).toBe("12:10, 25 min left");
		expect(head("27T13:00")).toBe("12:10, 40 min");
	});

	it("gives the real end of a session cut off at the end of the grid", () => {
		const long = make("27T12:10", 80 * 60);
		for (const at of ["27T12:05", "27T12:25", "30T20:00", "31T12:00"]) {
			const view = blockView(block({ session: long }), time(at), plain);
			expect(view.head).toBe("12:10 to Wed 20:10");
			expect(view.className).toContain(" is-cut");
		}
		expect(blockView(block(), now, plain).className).not.toContain("is-cut");
	});

	it("gives the day of the start of a session from an earlier day", () => {
		const session = make("27T12:10", 30 * 60);
		const view = (shownDay: number) =>
			blockView(block({ session }), time("28T12:05"), plain, shownDay);
		expect(view(1).head).toBe("12:10 to Mon 18:10");
		expect(view(2).head).toBe("Day 1, Sun 12:10 to Mon 18:10");
		const short = block({ session: make("28T05:30", 60) });
		const early = blockView(short, time("28T06:05"), plain, 2);
		expect(early.head).toBe("Day 1, Mon 05:30 to 06:30");
		expect(early.className).toContain(" is-cut");
	});

	it("keeps room for the longer head of a session that is cut off", () => {
		const session = make("27T12:10", 30 * 60);
		expect(
			[176, 193, 212, 230, 231, 500].map(
				(height) => blockView(block({ session, height }), now, plain).lines,
			),
		).toEqual([2, 3, 4, 4, 5, 6]);
	});

	it("carries on past midnight", () => {
		const [late, night] = layout(
			make("27T23:30", 60),
			make("28T00:30", 90),
		).map((b) => blockView(b, time("28T00:05"), plain));
		expect([late?.head, late?.style.top]).toEqual([
			"23:30, 25 min left",
			"122px",
		]);
		expect([night?.head, night?.style.top]).toEqual([
			"00:30, 1 h 30 min",
			"362px",
		]);
	});
});
