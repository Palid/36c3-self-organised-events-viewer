import { describe, expect, it } from "bun:test";
import {
	clashNotice,
	countOverlaps,
	OVERLAPS,
	overlapSentence,
	savedNotice,
	withSaved,
} from "./overlaps";
import { overlapsWith } from "./query";
import type { Session } from "./types";

const make = (
	id: string,
	start: string,
	minutes: number,
	over: Partial<Session> = {},
): Session => ({
	id,
	title: id,
	start: new Date(`2026-12-${start}:00+01:00`),
	minutes,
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
const among = (...saved: Session[]) =>
	Object.fromEntries(countOverlaps(saved, saved));

describe("countOverlaps, among saved sessions", () => {
	it("finds a pair and leaves out a session on its own", () => {
		expect(
			among(
				make("a", "27T12:00", 40),
				make("alone", "27T15:00", 40),
				make("b", "27T12:30", 40),
			),
		).toEqual({ a: 1, b: 1 });
	});

	it("counts both neighbours of the middle one in a chain of three", () => {
		expect(
			among(
				make("last", "27T13:00", 40),
				make("first", "27T12:00", 40),
				make("middle", "27T12:30", 40),
			),
		).toEqual({ first: 1, middle: 2, last: 1 });
	});

	it("does not count sessions that only touch", () => {
		expect(
			among(
				make("a", "27T12:00", 30),
				make("b", "27T12:30", 30),
				make("c", "27T13:00", 30),
			),
		).toEqual({});
	});

	it("counts sessions that share a single minute", () => {
		expect(among(make("a", "27T12:00", 31), make("b", "27T12:30", 30))).toEqual(
			{ a: 1, b: 1 },
		);
	});

	it("counts a session inside another, and two at the same time", () => {
		expect(
			among(make("long", "27T12:00", 180), make("inside", "27T13:00", 30)),
		).toEqual({ long: 1, inside: 1 });
		expect(among(make("a", "27T12:00", 30), make("b", "27T12:00", 30))).toEqual(
			{ a: 1, b: 1 },
		);
	});

	it("counts across midnight and across the change of day at 06:00", () => {
		expect(
			among(make("late", "27T23:30", 60), make("night", "28T00:15", 40)),
		).toEqual({ late: 1, night: 1 });
		expect(
			among(
				make("party", "28T05:00", 120),
				make("breakfast", "28T06:30", 60, { day: 2 }),
			),
		).toEqual({ party: 1, breakfast: 1 });
	});
});

describe("countOverlaps, for sessions that are not saved", () => {
	const saved = [make("a", "27T12:00", 40), make("b", "27T12:30", 40)];

	it("counts the saved sessions at the same time", () => {
		const sessions = [
			make("both", "27T12:35", 30),
			make("one", "27T12:45", 30),
			make("touches the end", "27T13:10", 30),
			make("touches the start", "27T11:30", 30),
			make("elsewhere", "27T16:00", 30),
		];
		expect(Object.fromEntries(countOverlaps(sessions, saved))).toEqual({
			both: 2,
			one: 1,
		});
	});

	it("finds nothing while nothing is saved", () => {
		expect(countOverlaps(saved, []).size).toBe(0);
	});
});

describe("countOverlaps, for a full day", () => {
	const opening = new Date("2026-12-27T11:00:00+01:00").getTime();
	const day = Array.from({ length: 400 }, (_, index) =>
		make(`session ${index}`, "27T11:00", 15 + ((index * 25) % 120), {
			start: new Date(opening + ((index * 35) % 1080) * 60_000),
		}),
	);
	const hundred = day.filter((_, index) => index % 4 === 0);
	const byTheDetails = (list: Session[], saved: Session[]) =>
		list
			.map((s) => [s.id, overlapsWith(s, saved).length] as [string, number])
			.filter(([, count]) => count > 0);

	it("agrees with the list in the details for a hundred saved sessions", () => {
		expect(hundred).toHaveLength(100);
		expect([...countOverlaps(day, hundred)]).toEqual(
			byTheDetails(day, hundred),
		);
		expect([...countOverlaps(hundred, hundred)]).toEqual(
			byTheDetails(hundred, hundred),
		);
	});
});

describe("wording", () => {
	it("starts every mark with the same word", () => {
		expect(OVERLAPS).toBe("Overlaps");
		expect(withSaved(1)).toBe("with 1 saved session");
		expect(overlapSentence(1)).toBe("Overlaps with 1 saved session");
		expect(overlapSentence(2)).toBe("Overlaps with 2 saved sessions");
	});

	it("says what a save leads to and how many saved sessions overlap", () => {
		expect(savedNotice(1)).toBe("Saved. Overlaps with 1 saved session.");
		expect(savedNotice(3)).toBe("Saved. Overlaps with 3 saved sessions.");
		expect(clashNotice(1)).toBe("1 of your saved sessions overlaps another.");
		expect(clashNotice(2)).toBe("2 of your saved sessions overlap.");
	});
});
