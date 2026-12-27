import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import type { Payload } from "./types";
import { isPayload, reviveSchedule } from "./wire";

describe("isPayload", () => {
	it("accepts the sample", () => {
		expect(isPayload(sample)).toBe(true);
	});

	it.each([
		["nothing", null],
		["undefined", undefined],
		["text", "payload"],
		["another version", { ...sample, version: 2 }],
		["days that are no list", { ...sample, days: {} }],
		["tracks that are no list", { ...sample, tracks: undefined }],
		["skipped entries that are no list", { ...sample, skipped: null }],
		["sessions that are no list", { ...sample, sessions: { length: 1 } }],
		["no session at all", { ...sample, sessions: [] }],
	])("rejects %s", (_, value) => {
		expect(isPayload(value)).toBe(false);
	});
});

describe("reviveSchedule", () => {
	const payload: Payload = {
		...(sample as Payload),
		skipped: [{ label: "Broken entry", reason: "no start time" }],
	};
	const schedule = reviveSchedule(payload);

	it("turns the times into dates", () => {
		expect(schedule.days[0]).toEqual({
			index: 1,
			date: "2026-12-27",
			start: new Date("2026-12-27T05:00:00Z"),
			end: new Date("2026-12-28T05:00:00Z"),
		});
		expect(schedule.sessions[0]?.start).toEqual(
			new Date("2026-12-27T10:00:00Z"),
		);
	});

	it("keeps everything else", () => {
		expect(schedule.days).toHaveLength(4);
		expect(schedule.sessions).toHaveLength(70);
		expect(schedule.sessions[0]?.title).toBe("40C3: Opening Ceremony");
		expect(schedule.tracks).toEqual(payload.tracks);
		expect(schedule.skipped).toEqual(payload.skipped);
	});
});
