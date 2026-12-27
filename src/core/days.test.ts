import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import {
	currentDay,
	dayLabels,
	dayPhase,
	nearestDayWithSessions,
	sessionsOfDay,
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

describe("sessionsOfDay", () => {
	it("keeps the sessions of that day in their order", () => {
		const list = [on(2), { ...on(1), id: "a" }, { ...on(1), id: "b" }];
		expect(sessionsOfDay(list, 1).map((s) => s.id)).toEqual(["a", "b"]);
		expect(sessionsOfDay(list, 3)).toEqual([]);
	});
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
