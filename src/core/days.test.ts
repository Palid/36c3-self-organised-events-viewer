import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import {
	currentDay,
	dayLabels,
	dayPhase,
	nearestDayWithSessions,
	sessionsOnDay,
} from "./days";
import type { Day, Payload, Session } from "./types";
import { reviveSchedule } from "./wire";

const { days, sessions } = reviveSchedule(sample as Payload);
const [first] = sessions;
if (!first) throw new Error("The sample has no sessions");
const [firstDay] = days;
if (!firstDay) throw new Error("The sample has no days");
const at = (time: string) => new Date(`2026-12-${time}:00+01:00`);
const on = (day: number): Session => ({ ...first, id: `day ${day}`, day });
const make = (time: string, minutes: number): Session => ({
	...first,
	start: at(time),
	minutes,
});

describe("currentDay", () => {
	it("is the day whose window holds the time", () => {
		expect(currentDay(days, at("27T12:05"))).toBe(1);
		expect(currentDay(days, at("28T05:59"))).toBe(1);
		expect(currentDay(days, at("28T06:00"))).toBe(2);
		expect(currentDay(days, at("29T12:00"))).toBe(3);
	});

	it("is the first day before the congress and the last one after it", () => {
		expect(currentDay(days, at("01T12:00"))).toBe(1);
		expect(currentDay(days, at("31T06:00"))).toBe(4);
		expect(currentDay(days, at("31T12:00"))).toBe(4);
	});

	it("is day 1 while there are no days", () => {
		expect(currentDay([], at("29T12:00"))).toBe(1);
	});
});

describe("dayLabels", () => {
	it("names a day by number and date", () => {
		expect(dayLabels(firstDay)).toEqual({
			label: "Day 1",
			short: "Sun 27",
			long: "Sun 27 Dec",
		});
	});

	it("writes a single-digit date without a zero", () => {
		const day: Day = { ...firstDay, index: 6, date: "2027-01-01" };
		expect(dayLabels(day)).toEqual({
			label: "Day 6",
			short: "Fri 1",
			long: "Fri 1 Jan",
		});
	});
});

describe("sessionsOnDay", () => {
	const night = make("27T11:00", 30 * 60);
	const lounge = make("27T13:00", 80 * 60);
	const early = make("28T05:30", 60);
	const breakfast = { ...make("28T10:00", 60), day: 2 };
	const list = [night, lounge, early, breakfast];
	const shown = (day: number, time: string) =>
		sessionsOnDay({ days, sessions: list }, day, at(time));

	it("adds what still runs from an earlier day once the day has begun", () => {
		expect(shown(1, "28T05:59")).toEqual([night, lounge, early]);
		expect(shown(2, "28T05:59")).toEqual([breakfast]);
		expect(shown(2, "28T06:00")).toEqual(list);
	});

	it("leaves it out from the moment it ends", () => {
		expect(shown(2, "28T16:59")).toEqual([night, lounge, breakfast]);
		expect(shown(2, "28T17:00")).toEqual([lounge, breakfast]);
	});

	it("adds a session of several days to each of them in turn", () => {
		expect(shown(3, "29T12:00")).toEqual([lounge]);
		expect(shown(2, "29T12:00")).toEqual([breakfast]);
		expect(shown(4, "30T20:59")).toEqual([lounge]);
		expect(shown(4, "30T21:00")).toEqual([]);
	});

	it("changes no other day", () => {
		for (const time of ["27T12:00", "28T12:00", "29T12:00"]) {
			expect(shown(1, time)).toEqual([night, lounge, early]);
		}
		expect(shown(3, "28T12:00")).toEqual([]);
	});
});

describe("dayPhase", () => {
	const list = [make("27T14:00", 60), make("27T12:00", 30)];
	const phase = (time: string) => dayPhase(list, at(time));

	it("is empty without sessions", () => {
		expect(dayPhase([], at("27T12:00"))).toBe("empty");
	});

	it("is ahead until the first session starts", () => {
		expect(phase("27T11:59")).toBe("ahead");
		expect(phase("27T12:00")).toBe("running");
	});

	it("is running between sessions and until the last one ends", () => {
		expect(phase("27T13:00")).toBe("running");
		expect(phase("27T14:59")).toBe("running");
	});

	it("is over once every session has ended", () => {
		expect(phase("27T15:00")).toBe("over");
	});
});

describe("nearestDayWithSessions", () => {
	it("takes the closest day that has sessions", () => {
		expect(nearestDayWithSessions([on(1), on(4)], days, 3)).toBe(4);
		expect(nearestDayWithSessions([on(1), on(4)], days, 2)).toBe(1);
	});

	it("takes the earlier day on a tie", () => {
		const list = [on(1), on(3)];
		expect(nearestDayWithSessions(list, days, 2)).toBe(1);
		expect(nearestDayWithSessions(list, days.toReversed(), 2)).toBe(1);
	});

	it("never answers with the day asked from", () => {
		expect(nearestDayWithSessions([on(2), on(4)], days, 2)).toBe(4);
		expect(nearestDayWithSessions([on(2)], days, 2)).toBeNull();
		expect(nearestDayWithSessions([], days, 1)).toBeNull();
	});
});
