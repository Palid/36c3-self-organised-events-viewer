import { describe, expect, it } from "bun:test";
import {
	detailsLabel,
	facts,
	hubLabel,
	languagesLabel,
	nextRows,
	otherDayRange,
	overlapRows,
	roomLabel,
	saveLabel,
	saveWord,
	startLabel,
	stateLabel,
	timeRange,
	titleIsLong,
	typeName,
} from "./details";
import { FIELDS } from "./fields";
import type { Session } from "./types";

const at = (time: string) => new Date(`2026-12-27T${time}:00+01:00`);
const make = (id: string, over: Partial<Session> = {}): Session => ({
	id,
	title: `Title ${id}`,
	start: at("12:10"),
	minutes: 40,
	day: 1,
	room: "fork",
	type: "sos",
	languages: ["en"],
	speakers: [],
	recorded: null,
	interpretations: [],
	format: "Other",
	url: "https://example.org/session",
	...over,
});

describe("the headline", () => {
	it("names the kind of session", () => {
		const types = ["official", "assembly", "sos", "other"] as const;
		const names = (format: string) =>
			types.map((type) => typeName(make("a", { type, format })));
		expect(names("Talk")).toEqual([
			"Official talk",
			"Assembly session",
			"Self-organized session",
			"Other session",
		]);
		expect(names("Concert")[0]).toBe("Official session");
	});

	it("calls a title long above 60 characters", () => {
		expect(titleIsLong("a".repeat(60))).toBe(false);
		expect(titleIsLong("a".repeat(61))).toBe(true);
	});

	it("gives the start and the end", () => {
		expect(timeRange(make("a"))).toEqual({ from: "12:10", to: "12:50" });
	});

	it("names the congress day only beside another day", () => {
		expect(timeRange(make("a"), 1).from).toBe("12:10");
		expect(timeRange(make("a"), 2)).toEqual({
			from: "Day 1, Sun 12:10",
			to: "12:50",
		});
	});

	it("counts the hours after midnight to the day before", () => {
		const night = make("a", {
			start: new Date("2026-12-28T00:15:00+01:00"),
			minutes: 30,
		});
		expect(timeRange(night, 1).from).toBe("00:15");
		expect(timeRange(night, 2)).toEqual({
			from: "Day 1, Mon 00:15",
			to: "00:45",
		});
	});

	it("tells the start only as a time on its own day", () => {
		const long = make("a", { minutes: 30 * 60 });
		expect(startLabel(long, 1)).toBe("12:10");
		expect(startLabel(long, 2)).toBe("Sun 12:10");
		expect(otherDayRange(long, 1)).toBe("");
		expect(otherDayRange(long, 2)).toBe("Day 1, Sun 12:10 to Mon 18:10");
	});

	it("says where the session stands", () => {
		const s = make("a", { minutes: 90 });
		expect(
			["11:00", "12:05", "12:10", "13:15", "13:40"].map((time) =>
				stateLabel(s, at(time)),
			),
		).toEqual([
			"Starts in 1 h 10 min",
			"Starts in 5 min",
			"1 h 30 min left",
			"25 min left",
			"Finished",
		]);
	});

	it("names the day of the end and counts the days of a long session", () => {
		const s = make("a", { minutes: 80 * 60 });
		expect(timeRange(s)).toEqual({ from: "12:10", to: "Wed 20:10" });
		expect(stateLabel(s, at("13:10"))).toBe("3 days 7 h left");
	});

	it("shows one minute until the start and the end", () => {
		const before = (time: string) => new Date(at(time).getTime() - 20_000);
		expect(stateLabel(make("a"), before("12:10"))).toBe("Starts in 1 min");
		expect(stateLabel(make("a"), before("12:50"))).toBe("1 min left");
	});

	it("names the languages", () => {
		const label = (languages: string[]) =>
			languagesLabel(make("a", { languages }));
		expect(label(["en"])).toBe("English");
		expect(label(["de", "en"])).toBe("German and English");
		expect(label(["en", "de", "es"])).toBe("English, German and Spanish");
		expect(label([])).toBe("Language not given");
	});

	it("names the room", () => {
		expect(roomLabel(make("a"))).toBe("fork");
		expect(roomLabel(make("a", { room: "" }))).toBe("No room given");
	});
});

describe("facts", () => {
	it("lists the further fields that have something to say", () => {
		const s = make("a", {
			subtitle: "Sub",
			speakers: ["Ada", "Grace"],
			recorded: false,
			format: "Workshop",
			host: "Hackspace",
		});
		expect(facts(s, FIELDS)).toEqual([
			{ label: "Speakers", value: "Ada, Grace" },
			{ label: "Recording", value: "Not recorded, be there" },
			{ label: "Format", value: "Workshop" },
			{ label: "Hosted by", value: "Hackspace" },
		]);
	});

	it("leaves out fields that are not available", () => {
		const s = make("a", { speakers: ["Ada"], format: "Talk" });
		const available = FIELDS.filter((f) => f.key === "format");
		expect(facts(s, available)).toEqual([{ label: "Format", value: "Talk" }]);
	});

	it("leaves out only a format that says nothing", () => {
		const s = make("a", { format: "Other", host: "Other" });
		expect(facts(s, FIELDS)).toEqual([{ label: "Hosted by", value: "Other" }]);
	});
});

describe("related sessions", () => {
	const s = make("a");

	it("lists saved sessions at the same time", () => {
		const saved = [
			s,
			make("later", { start: at("12:30"), minutes: 30 }),
			make("earlier", { start: at("12:00"), minutes: 20 }),
			make("after", { start: at("12:50") }),
		];
		expect(overlapRows(s, saved)).toEqual([
			{ id: "earlier", time: "12:00 to 12:20", title: "Title earlier" },
			{ id: "later", time: "12:30 to 13:00", title: "Title later" },
		]);
	});

	it("names the day of a saved session that starts on another day than a long one", () => {
		const long = make("long", { minutes: 30 * 60 });
		const today = make("today", { start: at("14:00") });
		const tomorrow = make("tomorrow", {
			start: new Date("2026-12-28T11:00:00+01:00"),
			day: 2,
		});
		expect(overlapRows(long, [today, tomorrow])).toEqual([
			{ id: "today", time: "14:00 to 14:40", title: "Title today" },
			{ id: "tomorrow", time: "Mon 11:00 to 11:40", title: "Title tomorrow" },
		]);
		expect(overlapRows(tomorrow, [today, long])).toEqual([
			{ id: "long", time: "Sun 12:10 to Mon 18:10", title: "Title long" },
		]);
		const after = { ...tomorrow, start: new Date("2026-12-28T18:10:00+01:00") };
		expect(overlapRows(after, [long])).toEqual([]);
	});

	it("gives only the times of short sessions on both sides of 06:00", () => {
		const early = make("early", { start: at("05:30"), minutes: 60, day: 0 });
		const next = make("next", { start: at("06:00"), minutes: 60 });
		expect(overlapRows(next, [early])).toEqual([
			{ id: "early", time: "05:30 to 06:30", title: "Title early" },
		]);
	});

	it("lists what follows a long session in its room only on the day it starts", () => {
		const long = make("long", { minutes: 30 * 60 });
		const during = make("during", { start: at("20:00") });
		const later = make("later", { start: at("21:00") });
		expect(nextRows(long, [long, during, later])).toEqual([]);
		expect(nextRows(during, [long, during, later])).toEqual([
			{ id: "later", time: "21:00", title: "Title later" },
		]);
	});

	it("lists what comes next in the room", () => {
		const day = [
			s,
			make("second", { start: at("13:25") }),
			make("first", { start: at("12:50") }),
			make("elsewhere", { start: at("13:00"), room: "modify" }),
			make("third", { start: at("15:00") }),
			make("tomorrow", {
				start: new Date("2026-12-28T12:00:00+01:00"),
				day: 2,
			}),
		];
		expect(nextRows(s, day)).toEqual([
			{ id: "first", time: "12:50", title: "Title first" },
			{ id: "second", time: "13:25", title: "Title second" },
		]);
		expect(nextRows(make("last", { start: at("16:00") }), day)).toEqual([]);
	});
});

describe("button wording", () => {
	it("says whether a session is saved", () => {
		expect(saveWord(true)).toBe("Saved");
		expect(saveWord(false)).toBe("Save");
	});

	it("names the session in buttons and links", () => {
		expect(saveLabel("T")).toBe("Save: T");
		expect(hubLabel("T")).toBe("Open on the hub: T");
		expect(detailsLabel("T")).toBe("Details: T");
	});
});
