import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import type { Payload } from "./types";
import { isPayload, isSnapshot, reviveSchedule, SNAPSHOT_PATH } from "./wire";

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

const [day] = sample.days;
const [first, ...others] = sample.sessions;
const withDay = (changes: object) => ({
	...sample,
	days: [{ ...day, ...changes }],
});
const withSession = (changes: object) => ({
	...sample,
	sessions: [...others, { ...first, ...changes }],
});

describe("isPayload, inside the lists", () => {
	it.each([
		["the optional fields missing", { track: undefined, trackSlug: undefined }],
		[
			"the optional fields filled",
			{
				subtitle: "a",
				description: "b",
				abstract: "f",
				track: "c",
				trackSlug: "d",
				host: "e",
			},
		],
		["nothing said about a recording", { recorded: null }],
		["no recording", { recorded: false }],
		["the type official", { type: "official" }],
		["the type assembly", { type: "assembly" }],
		["the type sos", { type: "sos" }],
		["the type other", { type: "other" }],
	])("accepts a session with %s", (_, changes) => {
		expect(isPayload(withSession(changes))).toBe(true);
	});

	it.each([
		"id",
		"title",
		"start",
		"minutes",
		"day",
		"room",
		"type",
		"languages",
		"speakers",
		"recorded",
		"interpretations",
		"format",
		"url",
	])("rejects a session without its %s", (key) => {
		expect(isPayload(withSession({ [key]: undefined }))).toBe(false);
	});

	it.each([
		["subtitle", null],
		["description", 1],
		["abstract", null],
		["track", {}],
		["trackSlug", 1],
		["host", []],
		["start", "soon"],
		["minutes", "30"],
		["minutes", Number.POSITIVE_INFINITY],
		["day", "1"],
		["type", "party"],
		["languages", "en"],
		["languages", ["en", null]],
		["speakers", [1]],
		["interpretations", [{}]],
		["recorded", "yes"],
	])("rejects a session whose %s is %p", (key, value) => {
		expect(isPayload(withSession({ [key]: value }))).toBe(false);
	});

	it.each([null, undefined, "text", 1])("rejects %p as a session", (value) => {
		expect(isPayload({ ...sample, sessions: [value] })).toBe(false);
	});

	it.each([
		["index", "1"],
		["date", "soon"],
		["start", undefined],
		["end", ""],
	])("rejects a day whose %s is %p", (key, value) => {
		expect(isPayload(withDay({ [key]: value }))).toBe(false);
	});

	it.each([
		["a track without a slug", { tracks: [{ name: "Science" }] }],
		["a track without a name", { tracks: [{ slug: "science" }] }],
		["a skipped entry without a label", { skipped: [{ reason: "a" }] }],
		["a skipped entry without a reason", { skipped: [{ label: "a" }] }],
	])("rejects %s", (_, changes) => {
		expect(isPayload({ ...sample, ...changes })).toBe(false);
	});

	it("accepts skipped entries", () => {
		const skipped = [{ label: "Broken entry", reason: "no start time" }];
		expect(isPayload({ ...sample, skipped })).toBe(true);
	});
});

describe("isSnapshot", () => {
	const snapshot = {
		generatedAt: "2026-12-27T10:40:00.000Z",
		etag: '"abc"',
		feedVersion: "",
		payload: sample,
	};

	it("accepts sessions with their time, tag and feed version", () => {
		expect(isSnapshot(snapshot)).toBe(true);
	});

	it.each([
		["nothing", null],
		["sessions alone", sample],
		["an unreadable time", { ...snapshot, generatedAt: "soon" }],
		["no tag", { ...snapshot, etag: undefined }],
		["no feed version", { ...snapshot, feedVersion: undefined }],
		["no sessions", { ...snapshot, payload: { ...sample, sessions: [] } }],
		[
			"sessions of an older format",
			{ ...snapshot, payload: { ...sample, version: 0 } },
		],
	])("rejects %s", (_, value) => {
		expect(isSnapshot(value)).toBe(false);
	});

	it("has the address that vercel.json and the service worker know", () => {
		expect(SNAPSHOT_PATH).toBe("/sessions-snapshot.json");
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
