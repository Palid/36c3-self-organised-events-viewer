import { describe, expect, it } from "bun:test";
import {
	detailsLabel,
	facts,
	hubLabel,
	languagesLabel,
	nextRows,
	overlapRows,
	roomLabel,
	saveLabel,
	saveWord,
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

	it("lists what comes next in the room", () => {
		const day = [
			s,
			make("second", { start: at("13:25") }),
			make("first", { start: at("12:50") }),
			make("elsewhere", { start: at("13:00"), room: "modify" }),
			make("third", { start: at("15:00") }),
		];
		expect(nextRows(s, day)).toEqual([
			{ id: "first", time: "12:50", title: "Title first" },
			{ id: "second", time: "13:25", title: "Title second" },
		]);
	});
});

describe("button wording", () => {
	it("says whether a session is saved", () => {
		expect(saveLabel(true, "T")).toBe("Remove from saved: T");
		expect(saveLabel(false, "T")).toBe("Save: T");
		expect(saveWord(true)).toBe("Saved");
		expect(saveWord(false)).toBe("Save");
	});

	it("names the session in links", () => {
		expect(hubLabel("T")).toBe("Open on the hub: T");
		expect(detailsLabel("T")).toBe("Details: T");
	});
});
