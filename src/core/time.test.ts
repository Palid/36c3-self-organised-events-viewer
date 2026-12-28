import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import {
	endOf,
	endsOnLaterDay,
	formatEnd,
	formatIsoDate,
	formatLength,
	formatSpan,
	formatTime,
	formatWithDay,
	jumpLabel,
	matchesCongressTime,
	minutesBetween,
	minutesUntil,
	progressOf,
	statusOf,
	whenLabel,
} from "./time";
import type { Payload, Session } from "./types";
import { reviveSchedule } from "./wire";

const { sessions } = reviveSchedule(sample as Payload);
const at = (time: string) => new Date(`2026-12-27T${time}:00+01:00`);
const now = at("12:05");
const get = (title: string): Session => {
	const found = sessions.find((s) => s.title.startsWith(title));
	if (!found) throw new Error(`No sample session starts with ${title}`);
	return found;
};
const make = (start: Date, minutes: number): Session => ({
	...get("Notes from"),
	start,
	minutes,
});

describe("formatting", () => {
	it("formats lengths", () => {
		expect([0, 25, 59, 60, 85, 360].map(formatSpan)).toEqual([
			"0 min",
			"25 min",
			"59 min",
			"1 h",
			"1 h 25 min",
			"6 h",
		]);
	});

	it("counts the days in a length of 24 hours or more", () => {
		expect(
			[60, 1439, 1440, 1441, 1800, 2880, 4800, 5760, 5761].map(formatLength),
		).toEqual([
			"1 h",
			"23 h 59 min",
			"1 day",
			"1 day 1 min",
			"1 day 6 h",
			"2 days",
			"3 days 8 h",
			"4 days",
			"4 days 1 min",
		]);
	});

	it("names the day in Hamburg", () => {
		expect(formatWithDay(new Date("2026-12-27T22:59:00Z"))).toBe("Sun 23:59");
		expect(formatWithDay(new Date("2026-12-27T23:00:00Z"))).toBe("Mon 00:00");
	});

	it("formats times in Hamburg, midnight as 00", () => {
		expect(formatTime(new Date("2026-12-27T23:15:00Z"))).toBe("00:15");
		expect(formatTime(new Date("2026-12-27T08:05:00Z"))).toBe("09:05");
	});

	it("formats times in Hamburg in summer too", () => {
		expect(formatTime(new Date("2026-07-15T12:30:00+02:00"))).toBe("12:30");
		expect(formatTime(new Date("2026-07-15T22:30:00Z"))).toBe("00:30");
		expect(
			whenLabel(
				make(new Date("2026-07-15T12:00:00+02:00"), 90),
				new Date("2026-07-15T12:05:00+02:00"),
			),
		).toBe("until 13:30");
	});

	it("gives the date in Hamburg", () => {
		expect(formatIsoDate(new Date("2026-12-27T21:00:00-08:00"))).toBe(
			"2026-12-28",
		);
		expect(formatIsoDate(new Date("2027-01-01T00:30:00+14:00"))).toBe(
			"2026-12-31",
		);
		expect(formatIsoDate(new Date("2026-07-14T22:30:00Z"))).toBe("2026-07-15");
	});

	it("rounds the minutes between two times", () => {
		expect(minutesBetween(at("12:00"), at("13:10"))).toBe(70);
		expect(minutesBetween(at("13:10"), at("12:00"))).toBe(-70);
		expect(
			minutesBetween(at("12:00"), new Date(at("12:00").getTime() + 40_000)),
		).toBe(1);
	});

	it("counts down to one minute and no further", () => {
		expect(minutesUntil(at("12:07"), now)).toBe(2);
		expect(minutesUntil(new Date(now.getTime() + 20_000), now)).toBe(1);
	});
});

describe("the time on the device", () => {
	const winter = new Date("2026-12-27T12:05:40+01:00");
	const summer = new Date("2026-07-15T12:05:40+02:00");

	it.each([
		["Berlin in winter", winter, -60, true],
		["Berlin in summer", summer, -120, true],
		["New York in winter", winter, 300, false],
		["London in winter", winter, 0, false],
		["Tokyo in winter", winter, -540, false],
		["Lagos in winter", winter, -60, true],
		["Lagos in summer", summer, -60, false],
		["Johannesburg in winter", winter, -120, false],
		["Johannesburg in summer", summer, -120, true],
		["Kolkata in winter", winter, -330, false],
		["Kolkata in summer", summer, -330, false],
	])("in %s", (_place, date, deviceOffset, same) => {
		expect(matchesCongressTime(date, deviceOffset)).toBe(same);
	});

	it("follows Hamburg when its clocks change", () => {
		const before = new Date("2026-10-25T00:59:59Z");
		const after = new Date("2026-10-25T01:00:00Z");
		expect(matchesCongressTime(before, -120)).toBe(true);
		expect(matchesCongressTime(after, -120)).toBe(false);
		expect(matchesCongressTime(after, -60)).toBe(true);
	});

	it("tells apart places a whole day from each other", () => {
		const date = new Date("2026-12-27T10:30:00Z");
		expect(matchesCongressTime(date, -60 - 24 * 60)).toBe(false);
	});
});

describe("the state of a session", () => {
	const s = make(at("12:00"), 40);

	it("is live from the start until just before the end", () => {
		expect(endOf(s)).toEqual(at("12:40"));
		expect(statusOf(s, at("11:59"))).toBe("upcoming");
		expect(statusOf(s, at("12:00"))).toBe("live");
		expect(statusOf(s, at("12:39"))).toBe("live");
		expect(statusOf(s, at("12:40"))).toBe("over");
	});

	it("measures progress between 0 and 1", () => {
		expect(
			["11:00", "12:00", "12:10", "12:40", "14:00"].map((time) =>
				progressOf(s, at(time)),
			),
		).toEqual([0, 0, 0.25, 1, 1]);
	});

	it("says how long a live session still runs", () => {
		expect(whenLabel(get("Notes from"), now)).toBe("10 min left");
		expect(whenLabel(get("Glory Nails"), now)).toBe("until 18:00");
		expect(whenLabel(get("The big lobby"), now)).toBe("1 h");
		expect(whenLabel(get("40C3: Opening"), now)).toBe("over since 11:30");
	});

	it("shows one minute until a live session ends", () => {
		const almostOver = new Date(at("12:40").getTime() - 20_000);
		expect(whenLabel(s, almostOver)).toBe("1 min left");
	});

	it("names the end only when more than an hour is left", () => {
		expect(whenLabel(make(at("12:00"), 65), now)).toBe("1 h left");
		expect(whenLabel(make(at("12:00"), 66), now)).toBe("until 13:06");
	});

	it.each([
		["12:00", 24 * 60 - 1, "Mon 11:59"],
		["12:00", 24 * 60, "Mon 12:00"],
		["12:00", 30 * 60, "Mon 18:00"],
		["12:00", 80 * 60, "Wed 20:00"],
		["12:00", 96 * 60, "Thu 12:00"],
		["06:00", 24 * 60, "Mon 06:00"],
		["18:00", 12 * 60, "Mon 06:00"],
		["00:00", 20 * 60, "Sun 20:00"],
	])("names the day of the end: from %s, %i minutes", (start, minutes, end) => {
		const long = make(at(start), minutes);
		expect(endsOnLaterDay(long)).toBe(true);
		expect(formatEnd(long)).toBe(end);
	});

	it.each([
		["22:00", 150, "00:30"],
		["18:01", 719, "06:00"],
		["04:30", 150, "07:00"],
		["06:00", 24 * 60 - 1, "05:59"],
		["09:00", 13 * 60, "22:00"],
	])(
		"gives only the time of the end: from %s, %i minutes",
		(start, minutes, end) => {
			const short = make(at(start), minutes);
			expect(endsOnLaterDay(short)).toBe(false);
			expect(formatEnd(short)).toBe(end);
		},
	);

	it("says when a session of more than a day ends", () => {
		const long = make(at("11:00"), 30 * 60);
		const label = (time: string) =>
			whenLabel(long, new Date(`2026-12-${time}:00+01:00`));
		expect(label("27T10:00")).toBe("1 day 6 h");
		expect(label("27T12:05")).toBe("until Mon 17:00");
		expect(label("28T16:35")).toBe("25 min left");
		expect(label("28T17:00")).toBe("over since Mon 17:00");
	});

	it("gives the jump bar a label", () => {
		expect(jumpLabel(make(at("11:00"), 30), now)).toBe("Finished");
		expect(jumpLabel(make(at("12:00"), 30), now)).toBe("Now");
		expect(jumpLabel(make(at("14:45"), 30), now)).toBe("14:00");
		expect(
			jumpLabel(make(new Date("2026-12-28T00:15:00+01:00"), 90), now),
		).toBe("00:00");
	});
});
