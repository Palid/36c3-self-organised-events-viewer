import { describe, expect, it } from "bun:test";
import type { WireSession } from "../core/types";
import { toPayload } from "./adapter";
import saved from "./fixtures/schedule-v2.json";

const days = [
	{
		index: 1,
		date: "2026-12-27",
		start: "2026-12-27T06:00:00+01:00",
		end: "2026-12-28T06:00:00+01:00",
	},
	{
		index: 2,
		date: "2026-12-28",
		start: "2026-12-28T06:00:00+01:00",
		end: "2026-12-29T06:00:00+01:00",
	},
];
const fourDays = [27, 28, 29, 30].map((date, position) => ({
	index: position + 1,
	date: `2026-12-${date}`,
	start: `2026-12-${date}T06:00:00+01:00`,
	end: `2026-12-${date + 1}T06:00:00+01:00`,
}));
const conference = {
	days,
	tracks: [{ slug: "live", name: "live!", colors: { light: "#f147d5" } }],
	rooms: [
		{ guid: "always", features: { recording: "RECORD_BY_DEFAULT" } },
		{ guid: "seldom", features: { recording: "NOT_RECORDED_BY_DEFAULT" } },
		{ guid: "forbidden", features: { recording: "RECORDING_FORBIDDEN" } },
		{ guid: "impossible", features: { recording: "RECORDING_NOT_POSSIBLE" } },
		{ guid: "unset", features: { recording: null } },
		{ guid: "bare" },
	],
	meta: { assemblies: [{ slug: "milliways", name: "Milliways" }] },
};
const event = {
	guid: "a",
	title: "Lockpicking",
	start: "2026-12-27T12:00:00+01:00",
	end: "2026-12-27T13:30:00+01:00",
	url: "https://events.ccc.de/congress/2026/hub/event/lockpicking/",
};

const read = (events: unknown[], changes: object = {}) => {
	const result = toPayload({
		schedule: { conference: { ...conference, ...changes }, events },
	});
	if (!result.ok) throw new Error(result.reason);
	return result.payload;
};
const session = (changes: object) => {
	const { sessions, skipped } = read([{ ...event, ...changes }]);
	expect(skipped).toEqual([]);
	return sessions[0];
};
const skippedWith = (entry: unknown) => {
	const { sessions, skipped } = read([entry, { ...event, guid: "good" }]);
	expect(sessions.map(({ id }) => id)).toEqual(["good"]);
	return skipped;
};

describe("the saved feed", () => {
	const result = toPayload(saved);
	if (!result.ok) throw new Error(result.reason);
	const { payload, feedVersion } = result;

	it("keeps every readable session with its hub link", () => {
		const links = saved.schedule.events
			.slice(0, 47)
			.map((entry) => [entry?.guid, entry?.url]);
		expect(payload.sessions).toHaveLength(47);
		expect(new Map(payload.sessions.map(({ id, url }) => [id, url]))).toEqual(
			new Map(links as [string, string][]),
		);
	});

	it("reports the broken entries one by one, in feed order", () => {
		expect(payload.skipped).toEqual([
			{
				label: "00000000-0000-4000-8000-000000000001",
				reason: "no title",
			},
			{ label: "Broken entry 2", reason: "no start or end time" },
			{ label: "Broken entry 3", reason: "no link to the hub" },
			{ label: "Broken entry 4", reason: "does not end after it starts" },
			{ label: "Broken entry 5", reason: "outside the congress days" },
			{ label: "40C3: Opening Ceremony", reason: "listed twice" },
			{ label: "Broken entry 6", reason: "unreadable entry" },
			{ label: "Entry 55", reason: "unreadable entry" },
			{
				label: "Broken entry 7",
				reason: "lasts longer than the whole congress",
			},
		]);
	});

	it("passes on the version, the days and the tracks", () => {
		expect(payload.version).toBe(1);
		expect(feedVersion).toBe(saved.schedule.version);
		expect(payload.days).toEqual(saved.schedule.conference.days);
		expect(payload.tracks).toEqual(
			saved.schedule.conference.tracks.map(({ slug, name }) => ({
				slug,
				name,
			})),
		);
	});

	it("maps a complete session", () => {
		expect(
			payload.sessions.find(({ title }) => title === "40C3: Opening Ceremony"),
		).toEqual({
			id: "67fc59ed-a487-5e7c-97bf-1a508a460e10",
			title: "40C3: Opening Ceremony",
			description: expect.stringMatching(/^Hier gibt’s die/),
			abstract: "Model Citizens, Platz nehmen!",
			start: "2026-12-27T11:00:00+01:00",
			minutes: 30,
			day: 1,
			room: "access",
			type: "official",
			languages: ["de"],
			speakers: ["tomate", "LJ"],
			track: "Chaos Community Creations",
			trackSlug: "chaos-community-creations",
			recorded: true,
			interpretations: ["en", "fr"],
			format: "Ceremony",
			host: expect.any(String),
			url: expect.stringMatching(/^https:\/\/events\.ccc\.de\//),
		});
	});
});

describe("the mapping", () => {
	it("needs only the required fields and leaves the others out", () => {
		const bare = {
			id: "a",
			title: "Lockpicking",
			start: event.start,
			minutes: 90,
			day: 1,
			room: "",
			type: "other",
			languages: [],
			speakers: [],
			recorded: null,
			interpretations: [],
			format: "Other",
			url: event.url,
		} satisfies WireSession;
		expect(session({})).toStrictEqual(bare);
		expect(
			session({
				subtitle: null,
				abstract: null,
				description: null,
				languages: null,
				participants: null,
				room: null,
				location: null,
				track: null,
				interpretations: null,
				flags: null,
				type: null,
				meta: null,
			}),
		).toStrictEqual(bare);
	});

	it("trims the title and the subtitle and drops a blank subtitle", () => {
		expect(session({ title: " Knots ", subtitle: " For all " })).toMatchObject({
			title: "Knots",
			subtitle: "For all",
		});
		expect(session({ subtitle: " " })).not.toHaveProperty("subtitle");
	});

	it("keeps the id unchanged", () => {
		expect(session({ guid: " a " })?.id).toBe(" a ");
	});

	it.each([
		[" https://events.ccc.de/a?b=%20#c\n", "https://events.ccc.de/a?b=%20#c"],
		["http://events.ccc.de", "http://events.ccc.de"],
		["HTTPS://events.ccc.de/", "HTTPS://events.ccc.de/"],
	])("passes on the link %p as %p", (url, link) => {
		expect(session({ url })?.url).toBe(link);
	});

	it.each([
		[{ en: " English ", de: "Deutsch" }, "Short", "English"],
		[{ en: " ", de: " Deutsch " }, "Short", "Deutsch"],
		[{ de: "Deutsch" }, "Short", "Deutsch"],
		[{ en: null, de: null }, " Abstract ", "Abstract"],
		[null, "Abstract", "Abstract"],
		[{ en: ". \n", de: ". \n" }, "Abstract", "Abstract"],
		[{ en: "." }, "42", "42"],
		[
			{ en: ".", de: "Über Knoten und Seile" },
			"Abstract",
			"Über Knoten und Seile",
		],
		[{ en: "Кто" }, "...", "Кто"],
	])("takes the description from %p and %p", (description, abstract, text) => {
		expect(session({ description, abstract })?.description).toBe(text);
	});

	it.each([
		["Beschreibung", "All about knots", "All about knots"],
		["(see abstract)", "All about knots", "All about knots"],
		["(see abstract)", "Knots for all.", "(see abstract)"],
		["(see abstract)", "...............", "(see abstract)"],
		["Knots for all..", "Bring your own rope", "Knots for all.."],
	])("chooses between the short %p and %p", (en, abstract, text) => {
		expect(session({ description: { en }, abstract })?.description).toBe(text);
	});

	it.each([
		[" ", " "],
		[".", "****"],
		["-", null],
	])(
		"leaves out the description when %p and %p say nothing",
		(en, abstract) => {
			expect(session({ description: { en }, abstract })).not.toHaveProperty(
				"description",
			);
		},
	);

	it.each([
		[
			"Bring your own rope",
			"All about knots",
			["Bring your own rope", "All about knots"],
		],
		["Seil", "Knot", ["Seil", "Knot"]],
		["All about knots", "Ambient-Set", ["All about knots", "Ambient-Set"]],
		["Bring your own rope", "***************", ["Bring your own rope"]],
		["All about knots", "all  About\nKNOTS", ["All about knots"]],
		[
			"All about  knots and ropes",
			"about knots AND",
			["All about  knots and ropes"],
		],
		[
			"about knots AND",
			"All about  knots and ropes",
			["All about  knots and ropes"],
		],
		[
			"All aboutknots, really",
			"All about knots",
			["All aboutknots, really", "All about knots"],
		],
		[
			"Das große Löten am Abend",
			"DAS GROSSE LÖTEN",
			["Das große Löten am Abend", "DAS GROSSE LÖTEN"],
		],
		[
			"All **about** [knots](https://c3.example/)",
			"All about knots",
			["All **about** [knots](https://c3.example/)"],
		],
		[
			"All **about** knots",
			"# All about\n[knots and](https://c3.example/) ropes",
			["# All about\n[knots and](https://c3.example/) ropes"],
		],
		[
			"Bring a laptop and [register here](https://c3.example/form).",
			"We solder. Bring a laptop and register here. See you",
			[
				"Bring a laptop and [register here](https://c3.example/form).",
				"We solder. Bring a laptop and register here. See you",
			],
		],
		[
			"We solder. Bring a laptop and register here. See you",
			"Bring a laptop and [register here](https://c3.example/form)",
			[
				"We solder. Bring a laptop and register here. See you",
				"Bring a laptop and [register here](https://c3.example/form)",
			],
		],
		[
			"See [all](https://c3.example/a) [knots](https://c3.example/b)",
			"See [all knots](https://c3.example/a)",
			["See [all](https://c3.example/a) [knots](https://c3.example/b)"],
		],
		[
			"See [all](https://c3.example/a) [knots](https://c3.example/b)",
			"See [all knots](https://c3.example/a) and ropes",
			[
				"See [all](https://c3.example/a) [knots](https://c3.example/b)",
				"See [all knots](https://c3.example/a) and ropes",
			],
		],
		[
			"All about knots",
			"All about [knots](https://c3.example/)",
			["All about [knots](https://c3.example/)"],
		],
		["http://c3.de", "All about knots", ["http://c3.de", "All about knots"]],
		[
			"http://c3.de",
			"All about knots: http://c3.de",
			["All about knots: http://c3.de"],
		],
		[
			"All about [our knots](https://c3.example/)",
			"All about [our knots](https://c3.example)",
			["All about [our knots](https://c3.example/)"],
		],
		[
			"All about [our knots](https://c3.example/)",
			"All about [our knots](https://C3.example/)",
			["All about [our knots](https://c3.example/)"],
		],
		[
			"All about [our knots](https://c3.example/a)",
			"All about [our knots](https://c3.example/A)",
			[
				"All about [our knots](https://c3.example/a)",
				"All about [our knots](https://c3.example/A)",
			],
		],
		[
			"All about knots: https://c3.example",
			"All about knots: https://c3.example/",
			["All about knots: https://c3.example"],
		],
		[
			"Our site https://C3.example/, all about knots",
			"Our site https://c3.example, all about knots",
			["Our site https://C3.example/, all about knots"],
		],
		[
			"Our site HTTP://c3.example is all about knots",
			"Our site http://c3.example/ is all about knots",
			["Our site HTTP://c3.example is all about knots"],
		],
		[
			"Our site https://[c3 is all about knots",
			"Our site https://[c3 is all about knots",
			["Our site https://[c3 is all about knots"],
		],
	])("keeps of the texts %p and %p only %p", (en, abstract, kept) => {
		const [description, other] = kept;
		const found = session({ description: { en }, abstract });
		expect(found?.description).toBe(description);
		expect(found?.abstract).toBe(other);
		expect(found && "abstract" in found).toBe(kept.length === 2);
	});

	it.each([
		["2026-12-27T06:00:00+01:00", 1],
		["2026-12-28T02:00:00+01:00", 1],
		["2026-12-28T04:59:00Z", 1],
		["2026-12-28T06:00:00+01:00", 2],
	])("puts a session at %s on day %i", (start, day) => {
		const end = "2026-12-28T07:00:00+01:00";
		expect(session({ start, end })?.day).toBe(day);
	});

	it.each([
		["1 min", 1],
		["23 h 59 min", 24 * 60 - 1],
		["24 h", 24 * 60],
		["30 h", 30 * 60],
		["80 h", 80 * 60],
		["the whole congress", 96 * 60],
	])("keeps a session of %s on the day it starts", (_, minutes) => {
		const start = "2026-12-27T06:00:00+01:00";
		const end = new Date(Date.parse(start) + minutes * 60_000).toISOString();
		const { sessions, skipped } = read([{ ...event, start, end }], {
			days: fourDays,
		});
		expect(skipped).toEqual([]);
		expect(sessions).toMatchObject([{ minutes, day: 1 }]);
	});

	it("measures the congress from its first day to its last, in any order", () => {
		const end = new Date(
			Date.parse(event.start) + 96 * 3_600_000,
		).toISOString();
		const changes = { days: fourDays.toReversed() };
		expect(read([{ ...event, end }], changes).sessions).toHaveLength(1);
	});

	it.each([
		["2026-12-28T05:59:00+01:00", "2026-12-28T06:29:00+01:00", 1],
		["2026-12-28T04:59:00Z", "2026-12-28T05:29:00Z", 1],
		["2026-12-27T20:59:00-08:00", "2026-12-28T00:29:00-05:00", 1],
		["2026-12-28T06:00:00+01:00", "2026-12-28T06:30:00+01:00", 2],
		["2026-12-28T05:00:00Z", "2026-12-28T05:30:00Z", 2],
		["2026-12-27T21:00:00-08:00", "2026-12-28T00:30:00-05:00", 2],
	])("reads %s to %s by its offset", (start, end, day) => {
		const found = session({ start, end });
		expect(found).toMatchObject({ day, minutes: 30 });
		expect(new Date(String(found?.start))).toEqual(
			new Date(day === 1 ? "2026-12-28T04:59:00Z" : "2026-12-28T05:00:00Z"),
		);
	});

	it("changes the day at 06:00 in summer time too", () => {
		const summer = [14, 15].map((date, position) => ({
			index: position + 1,
			date: `2026-07-${date}`,
			start: `2026-07-${date}T06:00:00+02:00`,
			end: `2026-07-${date + 1}T06:00:00+02:00`,
		}));
		const starts = ["2026-07-15T03:59:00Z", "2026-07-15T04:00:00Z"];
		const end = "2026-07-15T05:00:00Z";
		const { sessions } = read(
			starts.map((start) => ({ ...event, guid: start, start, end })),
			{ days: summer },
		);
		expect(sessions.map(({ day }) => day)).toEqual([1, 2]);
	});

	it("reads times in UTC", () => {
		expect(
			session({ start: "2026-12-27T11:00:00Z", end: "2026-12-27T12:00:00Z" }),
		).toMatchObject({ start: "2026-12-27T11:00:00Z", minutes: 60 });
	});

	it.each([
		{ subtitle: 7 },
		{ abstract: {} },
		{ description: "Knots" },
		{ description: { en: 7 } },
		{ languages: "de" },
		{ participants: {} },
		{ participants: [null, {}, { name: null }] },
		{ room: "Saal 1" },
		{ room: { guid: "unlisted" } },
		{ location: {} },
		{ location: "Saal 1" },
		{ track: {} },
		{ track: "live" },
		{ interpretations: [1] },
		{ flags: "DO_NOT_RECORD" },
		{ type: 7 },
		{ meta: "sos" },
		{ meta: { kind: 7, assembly: 7 } },
	])("treats the unreadable part %p as absent", (part) => {
		expect(session(part)).toStrictEqual(session({}));
	});

	it("keeps the readable part of a list or a description", () => {
		expect(
			session({
				description: { en: 7, de: "Knoten" },
				languages: ["de", null, "en"],
				interpretations: [null, "fr"],
				participants: [{ name: null }, { name: "Ada" }],
				flags: [null, "DO_NOT_RECORD"],
			}),
		).toMatchObject({
			description: "Knoten",
			languages: ["de", "en"],
			interpretations: ["fr"],
			speakers: ["Ada"],
			recorded: false,
		});
	});

	it("keeps the name of a room without an id", () => {
		expect(session({ room: { name: "Saal 1" } })).toMatchObject({
			room: "Saal 1",
			recorded: null,
		});
	});

	it("drops blank speakers and language codes", () => {
		expect(
			session({
				participants: [{ name: "" }, { name: "Ada" }, { name: " " }],
				languages: ["", "de", " ", "-DE"],
				interpretations: [" ", "en"],
			}),
		).toMatchObject({
			speakers: ["Ada"],
			languages: ["de"],
			interpretations: ["en"],
		});
	});

	it.each([
		[{ name: " Saal 1 ", guid: "x" }, { name: "Foyer" }, "Saal 1"],
		[{ name: " ", guid: "x" }, { name: " Foyer " }, "Foyer"],
		[undefined, { name: "Foyer" }, "Foyer"],
		[undefined, { name: " " }, ""],
		[{ name: "TBD", guid: "x" }, { name: "Foyer" }, "Foyer"],
		[{ name: "TBD", guid: "x" }, { name: "tba" }, ""],
	])("names the place from %p and %p", (room, location, name) => {
		expect(session({ room, location })?.room).toBe(name);
	});

	it.each([
		"TBD",
		"tbd",
		"Tbd",
		"TBA",
		" tba ",
		"t.b.d.",
		"T.B.A",
		"To be decided",
		"To be defined",
		"To be determined at time of event",
		"Will be confirmed",
		"Angabe folgt",
	])("treats the place %p as not named", (name) => {
		expect(session({ location: { name } })?.room).toBe("");
	});

	it.each([
		"TBD (likely Meow Meow Village)",
		"near VOC Office – TBD",
		"t-b-d",
		"TBC",
	])("keeps the place %p", (name) => {
		expect(session({ location: { name } })?.room).toBe(name);
	});

	it.each([
		["official", "official"],
		["assembly", "assembly"],
		["sos", "sos"],
		["party", "other"],
		[null, "other"],
	] as const)("reads the kind %p as %s", (kind, type) => {
		expect(session({ meta: { kind } })?.type).toBe(type);
	});

	it("shortens language codes", () => {
		expect(
			session({ languages: ["de-DE", "en"], interpretations: ["FR", "fr-CA"] }),
		).toMatchObject({ languages: ["de", "en"], interpretations: ["fr"] });
	});

	it("lists the speakers in order", () => {
		expect(
			session({ participants: [{ name: "Zoe" }, { name: "Ada" }] })?.speakers,
		).toEqual(["Zoe", "Ada"]);
	});

	it("lists a repeated speaker once, in the first place", () => {
		const participants = ["Zoe", "Ada", " Zoe ", "zoe"].map((name) => ({
			name,
		}));
		expect(session({ participants })?.speakers).toEqual(["Zoe", "Ada", "zoe"]);
	});

	it("names the track, or shows the slug of an unknown one", () => {
		expect(session({ track: { slug: "live" } })).toMatchObject({
			track: "live!",
			trackSlug: "live",
		});
		expect(session({ track: { slug: "new" } })).toMatchObject({
			track: "new",
			trackSlug: "new",
		});
	});

	it.each([
		["always", [], true],
		["always", ["DO_NOT_RECORD"], false],
		["always", ["SELF_ORGANIZED"], true],
		["seldom", [], false],
		["forbidden", [], false],
		["impossible", [], false],
		["unset", [], null],
		["bare", [], null],
		["bare", ["DO_NOT_RECORD"], false],
		["unlisted", [], null],
	])("in the room %s with the flags %p, recorded is %p", (guid, flags, is) => {
		expect(session({ room: { name: "Room", guid }, flags })?.recorded).toBe(is);
	});

	it.each([
		["TALK", "Talk"],
		["WORKSHOP", "Workshop"],
		["CONCERT", "Concert"],
		["CEREMONY", "Ceremony"],
		["OTHER", "Other"],
	])("reads the format %s as %s", (type, format) => {
		expect(session({ type })?.format).toBe(format);
	});

	it("names the hosting assembly when it is known", () => {
		expect(session({ meta: { assembly: "milliways" } })?.host).toBe(
			"Milliways",
		);
		expect(session({ meta: { assembly: "gone" } })).not.toHaveProperty("host");
	});

	it("sorts by the moment of the start, then by title", () => {
		const { sessions } = read([
			{ ...event, guid: "late", start: "2026-12-27T12:15:00+01:00" },
			{ ...event, guid: "z", title: "Zebra" },
			{ ...event, guid: "umlaut", title: "Äpfel" },
			{ ...event, guid: "utc", start: "2026-12-27T10:30:00Z" },
			{ ...event, guid: "b", title: "bees" },
		]);
		expect(sessions.map(({ id }) => id)).toEqual([
			"utc",
			"umlaut",
			"b",
			"z",
			"late",
		]);
	});
});

describe("skipped entries", () => {
	it.each([
		["no title", { title: undefined }],
		["no title", { title: " ", start: "soon", url: "" }],
		["no start or end time", { start: "soon", url: "" }],
		["no start or end time", { end: null }],
		["no start or end time", { start: "2026-12-27T12:00:00" }],
		["no start or end time", { end: "2026-12-27T13:30:00" }],
		["no start or end time", { start: "27 December 2026 12:00 +0100" }],
		["no start or end time", { start: "2026-12-27T12:00:00 +01:00" }],
		["no link to the hub", { url: " ", guid: 7 }],
		["no link to the hub", { url: undefined }],
		["no link to the hub", { url: "javascript:alert(1)//https://ccc.de" }],
		["no link to the hub", { url: "data:text/html,https://ccc.de" }],
		["no link to the hub", { url: "ftp://events.ccc.de/" }],
		["no link to the hub", { url: "/congress/2026/hub/" }],
		["no link to the hub", { url: "//events.ccc.de/" }],
		["no link to the hub", { url: "https:event" }],
		["no link to the hub", { url: "https://" }],
		["unreadable entry", { guid: " " }],
		["unreadable entry", { guid: undefined }],
		["does not end after it starts", { end: event.start }],
		["does not end after it starts", { end: "2026-12-20T12:00:00+01:00" }],
		[
			"does not end after it starts",
			{ start: "2027-01-02T12:00:00Z", end: "2027-01-01T12:00:00Z" },
		],
		[
			"lasts longer than the whole congress",
			{ end: "2026-12-29T12:01:00+01:00" },
		],
		["outside the congress days", { start: "2026-12-27T05:59:00+01:00" }],
		[
			"outside the congress days",
			{ start: "2026-12-29T06:00:00+01:00", end: "2026-12-29T07:00:00+01:00" },
		],
	])("says %p for %p", (reason, changes) => {
		expect(skippedWith({ ...event, ...changes })).toMatchObject([{ reason }]);
	});

	it("skips a session one minute longer than the congress", () => {
		const { sessions, skipped } = read(
			[event, { ...event, guid: "b", end: "2026-12-31T12:01:00+01:00" }],
			{ days: fourDays },
		);
		expect(sessions).toHaveLength(1);
		expect(skipped).toEqual([
			{ label: "Lockpicking", reason: "lasts longer than the whole congress" },
		]);
	});

	it.each([null, "text", 7])("cannot read %p", (entry) => {
		expect(skippedWith(entry)).toEqual([
			{ label: "Entry 1", reason: "unreadable entry" },
		]);
	});

	it("labels an entry by its title, else its id, else its position", () => {
		expect(skippedWith({ title: "Knots", guid: "a" })[0]?.label).toBe("Knots");
		expect(skippedWith({ guid: "a" })[0]?.label).toBe("a");
		expect(skippedWith({})[0]?.label).toBe("Entry 1");
	});

	it("keeps the first of two entries with one id", () => {
		const { sessions, skipped } = read([event, { ...event, title: "Copy" }]);
		expect(sessions.map(({ title }) => title)).toEqual(["Lockpicking"]);
		expect(skipped).toEqual([{ label: "Copy", reason: "listed twice" }]);
	});

	it("does not let a broken entry block a good one with the same id", () => {
		const { sessions, skipped } = read([
			{ ...event, start: "2026-12-01T12:00:00Z" },
			event,
		]);
		expect(sessions).toHaveLength(1);
		expect(skipped).toHaveLength(1);
	});
});

describe("the envelope", () => {
	it("does without version, tracks, rooms and assemblies", () => {
		const entry = { ...event, room: { name: "Saal 1", guid: "always" } };
		for (const conference of [
			{ days },
			{ days, tracks: null, rooms: null, meta: null },
			{ days, meta: {} },
		]) {
			expect(
				toPayload({ schedule: { conference, events: [entry] } }),
			).toMatchObject({
				ok: true,
				feedVersion: "",
				payload: { tracks: [], sessions: [{ recorded: null }] },
			});
		}
	});

	it("drops unreadable tracks, rooms and assemblies and keeps the others", () => {
		const broken = [null, "text", {}, { slug: 7, guid: 7, name: "Seven" }];
		const { tracks, sessions } = read(
			[
				{
					...event,
					track: { slug: "live" },
					room: { name: "Saal 1", guid: "always" },
					meta: { assembly: "milliways" },
				},
			],
			{
				tracks: [...broken, { slug: "live", name: null }, ...conference.tracks],
				rooms: [...broken, ...conference.rooms],
				meta: {
					assemblies: [...broken, ...conference.meta.assemblies],
				},
			},
		);
		expect(tracks).toEqual([{ slug: "live", name: "live!" }]);
		expect(sessions).toMatchObject([
			{ track: "live!", trackSlug: "live", recorded: true, host: "Milliways" },
		]);
	});

	it("treats a reference to a dropped entry as absent", () => {
		const { tracks, sessions } = read(
			[
				{
					...event,
					track: { slug: "live" },
					room: { name: "Saal 1", guid: "always" },
					meta: { assembly: "milliways" },
				},
			],
			{
				tracks: [{ slug: "live", name: null }],
				rooms: [{ guid: "always", features: { recording: 7 } }],
				meta: { assemblies: [{ slug: "milliways", name: " " }] },
			},
		);
		expect(tracks).toEqual([]);
		expect(sessions).toMatchObject([{ room: "Saal 1", recorded: null }]);
		for (const key of ["track", "trackSlug", "host"]) {
			expect(sessions[0]).not.toHaveProperty(key);
		}
	});

	it("reads the feed when a side list or the version has the wrong type", () => {
		for (const [version, list, meta] of [
			[7, "none", "none"],
			[null, {}, { assemblies: {} }],
		]) {
			expect(
				toPayload({
					schedule: {
						version,
						conference: { days, tracks: list, rooms: list, meta },
						events: [event],
					},
				}),
			).toMatchObject({ ok: true, feedVersion: "", payload: { tracks: [] } });
		}
	});

	it.each(["27.12.2026", "2026-12-27T06:00:00+01:00", "", null, undefined])(
		"takes the date of a day from its start when the date is %p",
		(date) => {
			const payload = read([event], { days: [{ ...days[0], date }] });
			expect(payload.days).toEqual(days.slice(0, 1));
		},
	);

	it.each([
		"2026-12-27T05:00:00Z",
		"2026-12-27T00:00:00-05:00",
		"2026-12-26T21:00:00-08:00",
		"2026-12-27T19:00:00+14:00",
	])("takes that date in Hamburg when the start is %p", (start) => {
		const day = { ...days[0], date: "", start };
		expect(read([event], { days: [day] }).days[0]?.date).toBe("2026-12-27");
	});

	it("prefers the date the day gives", () => {
		const day = { ...days[0], date: "2026-12-26" };
		expect(read([event], { days: [day] }).days[0]?.date).toBe("2026-12-26");
	});

	it.each([
		["unreadable feed", null],
		["unreadable feed: schedule", {}],
		["unreadable feed: schedule.conference", { schedule: { events: [] } }],
		["unreadable feed: schedule.events", { schedule: { conference } }],
		[
			"unreadable feed: schedule.conference.days",
			{ schedule: { conference: { days: [] }, events: [event] } },
		],
		[
			"unreadable feed: schedule.conference.days.0.end",
			{
				schedule: {
					conference: { days: [{ ...days[0], end: "late" }] },
					events: [event],
				},
			},
		],
		[
			"unreadable feed: schedule.conference.days.0.start",
			{
				schedule: {
					conference: { days: [{ ...days[0], start: "2026-12-27T06:00:00" }] },
					events: [event],
				},
			},
		],
		["no readable session", { schedule: { conference, events: [null] } }],
	])("fails with %p", (reason, feed) => {
		expect(toPayload(feed)).toEqual({ ok: false, reason });
	});
});
