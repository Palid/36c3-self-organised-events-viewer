import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json";
import { colourClass, TRACK_CLASS } from "./colours";
import type { Payload, Session } from "./types";
import { reviveSchedule } from "./wire";

const { sessions, tracks } = reviveSchedule(sample as Payload);
const [first] = sessions;
if (!first) throw new Error("The sample has no sessions");
const { track: _track, trackSlug: _trackSlug, ...trackless } = first;
const make = (over: Partial<Session>): Session => ({ ...trackless, ...over });

describe("colourClass", () => {
	it("uses the track colour only when asked", () => {
		const s = make({ type: "official", trackSlug: "hardware" });
		expect(colourClass(s, true)).toBe("track-hardware");
		expect(colourClass(s, false)).toBe("type-official");
	});

	it("falls back to the type without a track or with one that has no colour", () => {
		expect(colourClass(make({ type: "sos" }), true)).toBe("type-sos");
		expect(colourClass(make({ type: "other" }), true)).toBe("type-other");
		expect(
			colourClass(make({ type: "assembly", trackSlug: "poetry" }), true),
		).toBe("type-assembly");
		expect(
			colourClass(make({ type: "sos", trackSlug: "constructor" }), true),
		).toBe("type-sos");
	});

	it("gives DJ sets and live music colours of their own", () => {
		const music = (trackSlug: string) =>
			colourClass(make({ type: "official", trackSlug }), true);
		expect(music("dj-set")).toBe("track-dj");
		expect(music("live")).toBe("track-live");
		const classes = Object.values(TRACK_CLASS);
		expect(new Set(classes).size).toBe(classes.length);
	});

	it("gives each designed track its own colour", () => {
		expect(tracks.map((track) => TRACK_CLASS[track.slug])).toEqual([
			"track-hardware",
			"track-community",
			"track-art",
			"track-ethics",
			"track-science",
			"track-security",
			"track-entertainment",
		]);
	});
});
