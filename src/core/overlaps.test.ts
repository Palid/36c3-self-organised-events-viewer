import { describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import {
	countOverlapPairs,
	countOverlaps,
	describeOverlap,
	justSavedHeading,
	keepLabel,
	MANY,
	mostAtOnce,
	otherTimes,
	overlapAxis,
	overlapGroups,
	overlapHeading,
	overlapOf,
	overlapParts,
	overlapZones,
	recordingNote,
	savedNotice,
	savedSummary,
	sharedMinutes,
	shortOverlap,
	toUnsave,
	undoLabel,
} from "./overlaps";
import { overlapsWith } from "./query";
import { formatTime } from "./time";
import type { Payload, Session } from "./types";
import { reviveSchedule } from "./wire";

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
	it("says what a save leads to", () => {
		expect(savedNotice(1)).toBe("Saved. Overlaps with 1 saved session.");
		expect(savedNotice(3)).toBe("Saved. Overlaps with 3 saved sessions.");
	});
});

const { sessions } = reviveSchedule(sample as Payload);
const get = (title: string): Session => {
	const found = sessions.find((s) => s.title.startsWith(title));
	if (!found) throw new Error(`No sample session starts with ${title}`);
	return found;
};
const notes = get("Notes from");
const lobby = get("The big lobby");
const railway = get("Securing Future");
const silence = get("Data Silence");
const wallet = get("Digitale Brief");
const juche = get("Jucheware");
const fairphone = get("Fairphone");
const six = [notes, lobby, railway, silence, wallet, juche];
const seven = [
	"The big lobby",
	"Securing Future",
	"Reclaiming",
	"Bikesharing",
	"Graswurzel",
	"Fairphone",
	"Data Silence",
].map(get);

const titles = (list: Session[]) => list.map((s) => s.title);
const ids = (list: Session[]) => list.map((s) => s.id);
const zonesOf = (saved: Session[]) =>
	overlapZones(saved).map((z) => [
		formatTime(z.start),
		z.minutes,
		z.atOnce,
		ids(z.sessions),
	]);

describe("the overlap of one session", () => {
	it("says how much of it is lost and against what", () => {
		expect(overlapOf(notes, six)).toMatchObject({
			minutes: 5,
			tag: "5 min overlap",
			share: "5 of 40 min",
			against: lobby.title,
		});
		expect(overlapOf(lobby, six)).toMatchObject({
			minutes: 45,
			share: "45 of 60 min",
			against: "2 sessions",
		});
		expect(overlapOf(railway, six)).toMatchObject({
			minutes: 40,
			share: "All 40 min",
			against: lobby.title,
		});
		expect(overlapOf(juche, six)).toMatchObject({
			others: [],
			minutes: 0,
			parts: [],
		});
	});

	it("writes long overlaps in hours", () => {
		const long = make("long", "27T12:00", 90);
		const other = make("other", "27T12:00", 180);
		expect(overlapOf(long, [other])).toMatchObject({
			tag: "1 h 30 min overlap",
			share: "All 1 h 30 min",
		});
	});

	it("works before saving", () => {
		const overlap = overlapOf(fairphone, [silence, railway, lobby]);
		expect(titles(overlap.others)).toEqual(titles([lobby, railway, silence]));
		expect(overlap.minutes).toBe(50);
	});

	it("works past midnight", () => {
		const late = make("late", "27T23:30", 60);
		const night = make("night", "28T00:15", 60);
		expect(overlapOf(late, [night]).share).toBe("15 of 60 min");
		expect(zonesOf([late, night])).toEqual([
			["00:15", 15, 2, ["late", "night"]],
		]);
		expect(overlapGroups([night, late]).map(ids)).toEqual([["late", "night"]]);
	});

	it("counts minutes that several sessions share only once", () => {
		const s = make("s", "27T12:00", 60);
		const others = [
			make("b", "27T12:15", 30),
			make("a", "27T12:00", 30),
			make("inside", "27T12:20", 5),
		];
		expect(overlapParts(s, others)).toEqual({
			minutes: 45,
			parts: [{ at: 0, length: 75 }],
		});
	});

	it("joins parts that follow each other and keeps separate ones apart", () => {
		const s = make("s", "27T12:00", 100);
		expect(
			overlapParts(s, [
				make("a", "27T12:10", 10),
				make("b", "27T12:20", 10),
				make("c", "27T12:50", 10),
			]),
		).toEqual({
			minutes: 30,
			parts: [
				{ at: 10, length: 20 },
				{ at: 50, length: 10 },
			],
		});
	});

	it("leaves out itself and sessions that only touch it or are elsewhere", () => {
		const s = make("s", "27T12:00", 30);
		expect(
			overlapParts(s, [
				s,
				make("before", "27T11:30", 30),
				make("after", "27T12:30", 30),
				make("later", "27T15:00", 30),
			]),
		).toEqual({ minutes: 0, parts: [] });
	});

	it("shares no minutes with a session that only touches it or is elsewhere", () => {
		const a = make("a", "27T12:00", 30);
		expect(sharedMinutes(a, make("b", "27T12:30", 30))).toBe(0);
		expect(sharedMinutes(a, make("c", "27T15:00", 30))).toBe(0);
		expect(sharedMinutes(a, make("d", "27T12:29", 30))).toBe(1);
	});
});

describe("words about an overlap", () => {
	const s = make("s", "27T12:00", 60);
	const describing = (start: string, minutes: number) =>
		describeOverlap(s, make("other", start, minutes));

	it("says which part of the other session runs at the same time", () => {
		const all = "All of it runs during this one.";
		expect(describing("27T12:10", 20)).toBe(all);
		expect(describing("27T12:00", 60)).toBe(all);
		expect(describing("27T11:50", 80)).toBe(
			"It runs before, during and after this one.",
		);
		expect(describing("27T11:30", 45)).toBe(
			"Its last 15 min run into this one.",
		);
		expect(describing("27T11:30", 90)).toBe("Its last 1 h run into this one.");
		expect(describing("27T12:40", 45)).toBe(
			"Its first 20 min run during this one.",
		);
		expect(describing("27T12:00", 90)).toBe(
			"Its first 1 h run during this one.",
		);
	});

	it("says whether it can be watched later", () => {
		const recorded = (value: boolean | null) =>
			recordingNote(make("a", "27T12:00", 30, { recorded: value }));
		expect(recorded(true)).toBe("Recorded, so you can watch it later.");
		expect(recorded(false)).toBe("Not recorded.");
		expect(recorded(null)).toBe("");
	});

	it("heads the block in the details", () => {
		expect(overlapHeading(0, true)).toBe("No overlaps left");
		expect(overlapHeading(0, false)).toBe("No overlaps left");
		expect(overlapHeading(1, true)).toBe("Overlaps a saved session");
		expect(overlapHeading(1, false)).toBe("Would overlap a saved session");
		expect(overlapHeading(3, true)).toBe("Overlaps 3 saved sessions");
		expect(overlapHeading(3, false)).toBe("Would overlap 3 saved sessions");
	});

	it("heads the warning right after saving", () => {
		expect(justSavedHeading(1)).toBe("Saved, but it overlaps another one");
		expect(justSavedHeading(3)).toBe("Saved, but it overlaps 3 others");
	});
});

describe("the shared time axis", () => {
	const labels = (list: Session[]) =>
		overlapAxis(list).ticks.map((t) => t.label);

	it("marks every half hour over two hours or less", () => {
		const axis = overlapAxis([notes, lobby, railway]);
		expect(axis.ticks.map((t) => t.label)).toEqual([
			"11:30",
			"12:00",
			"12:30",
			"13:00",
		]);
		expect(axis.ticks.map((t) => t.at)).toEqual([0, 25, 50, 75]);
		expect(axis.bar(railway).at).toBeCloseTo(50);
		expect(labels([make("a", "27T12:00", 120)])).toEqual([
			"12:00",
			"12:30",
			"13:00",
			"13:30",
		]);
	});

	it("marks every full hour over more than two hours", () => {
		const a = make("a", "27T12:40", 30);
		const b = make("b", "27T14:00", 50);
		const axis = overlapAxis([b, a]);
		expect(axis.ticks).toEqual([
			{ label: "13:00", at: 20 },
			{ label: "14:00", at: 60 },
		]);
		expect(axis.bar(b)).toEqual({ at: 60, length: expect.closeTo(100 / 3) });
	});
});

describe("saved sessions that touch each other", () => {
	it("form one group each", () => {
		expect(overlapGroups(six).map((g) => g.length)).toEqual([3, 2, 1]);
		expect(countOverlapPairs(six)).toBe(3);
	});

	it("are apart when one starts as the other ends", () => {
		const a = make("a", "27T12:00", 30);
		const b = make("b", "27T12:30", 30);
		expect(countOverlapPairs([a, b])).toBe(0);
		expect(overlapGroups([b, a]).map(ids)).toEqual([["a"], ["b"]]);
		expect(overlapZones([a, b])).toEqual([]);
	});

	it("stay together while a long one is still running", () => {
		const group = [
			make("after", "27T13:00", 30),
			make("short", "27T12:10", 10),
			make("long", "27T12:00", 120),
		];
		expect(overlapGroups(group).map(ids)).toEqual([["long", "short", "after"]]);
	});

	it("come shortest first when they start together", () => {
		const group = [make("long", "27T12:00", 60), make("short", "27T12:00", 30)];
		expect(overlapGroups(group).map(ids)).toEqual([["short", "long"]]);
	});

	it("make no group while nothing is saved", () => {
		expect(overlapGroups([])).toEqual([]);
	});
});

describe("the stretches with two or more at once", () => {
	it("give each its start and length", () => {
		expect(
			overlapZones(six).map((z) => [formatTime(z.start), z.minutes]),
		).toEqual([
			["12:10", 5],
			["12:30", 40],
			["13:30", 35],
		]);
	});

	it("join when one follows the other, whatever the order saved", () => {
		const saved = [
			make("c", "27T12:30", 30),
			make("d", "27T12:30", 30),
			make("a", "27T12:00", 30),
			make("b", "27T12:00", 30),
		];
		expect(zonesOf(saved)).toEqual([["12:00", 60, 2, ["c", "d", "a", "b"]]]);
	});

	it("leave out sessions that only touch them", () => {
		const saved = [
			make("before", "27T11:30", 30),
			make("a", "27T12:00", 30),
			make("b", "27T12:00", 30),
			make("after", "27T12:30", 30),
		];
		expect(zonesOf(saved)).toEqual([["12:00", 30, 2, ["a", "b"]]]);
	});

	it("say how many run at once", () => {
		expect(
			overlapZones(seven).map((z) => [
				formatTime(z.start),
				z.minutes,
				z.atOnce,
				z.sessions.length,
			]),
		).toEqual([
			["12:30", 45, 6, 6],
			["13:25", 40, 2, 2],
		]);
	});
});

describe("many at once", () => {
	const three = [
		make("a", "27T12:00", 60),
		make("b", "27T12:10", 60),
		make("c", "27T12:20", 60),
	];

	it("starts at four overlapping sessions", () => {
		expect(MANY).toBe(4);
	});

	it("counts how many run at the same moment", () => {
		expect(mostAtOnce(seven)).toBe(6);
		expect(mostAtOnce(six)).toBe(2);
		expect(mostAtOnce(three)).toBe(3);
		expect(
			mostAtOnce([make("a", "27T12:00", 30), make("b", "27T12:30", 30)]),
		).toBe(1);
		expect(mostAtOnce([])).toBe(0);
	});

	it("sums up the saved sessions", () => {
		expect(savedSummary([])).toBe("0 sessions, no overlaps");
		expect(savedSummary([juche])).toBe("1 session, no overlaps");
		expect(savedSummary(three.slice(0, 2))).toBe("2 sessions, 1 overlap");
		expect(savedSummary(six)).toBe("6 sessions, 3 overlaps");
		expect(savedSummary(three)).toBe("3 sessions, up to 3 at once");
		expect(savedSummary(seven)).toBe("7 sessions, up to 6 at once");
	});

	it("unsaves only what overlaps the one you keep", () => {
		const keep = get("Reclaiming");
		const gone = toUnsave(keep, seven);
		const left = seven.filter((s) => !gone.includes(s));
		expect(gone).toHaveLength(5);
		expect(left).toEqual([keep, silence]);
		expect(countOverlapPairs(left)).toBe(0);
	});
});

describe("the short words about an overlap", () => {
	const s = make("a", "27T12:00", 60);
	const other = (recorded: boolean | null) =>
		make("b", "27T12:25", 60, { recorded });

	it("gives the shared time", () => {
		expect(shortOverlap(s, other(true))).toEqual({
			text: "35 min overlap",
			notRecorded: false,
		});
	});

	it("adds the recording only for a session that is not recorded", () => {
		expect(shortOverlap(s, other(false)).notRecorded).toBe(true);
		expect(shortOverlap(s, other(null)).notRecorded).toBe(false);
	});

	it("counts what keeping and undoing change", () => {
		expect(keepLabel(5)).toBe("Keep this, unsave 5");
		expect(undoLabel(5)).toBe("Undo, save 5 again");
	});
});

describe("the times of the other session", () => {
	const session = (start: string, minutes: number) =>
		({ start: new Date(`2026-12-${start}:00+01:00`), minutes }) as Session;
	const short = session("27T13:00", 60);
	const long = session("27T11:00", 30 * 60);

	it("are left to the bars within one day", () => {
		expect(otherTimes(short, short)).toBe("");
	});

	it("name the day when either session lasts into another", () => {
		expect(otherTimes(long, short)).toBe("Sun 13:00 to 14:00");
		expect(otherTimes(short, long)).toBe("Sun 11:00 to Mon 17:00");
	});
});

describe("the hour labels of a long axis", () => {
	const spanning = (hours: number) => labels(hours).length;
	const labels = (hours: number) =>
		overlapAxis([
			{
				id: "long",
				start: new Date("2026-12-27T12:00:00+01:00"),
				minutes: hours * 60,
			} as Session,
		]).ticks.map((tick) => tick.label);

	it("name the day when the ticks are days apart", () => {
		expect(labels(80)).toEqual(["Mon", "Tue", "Wed"]);
	});

	it.each([3, 6, 8, 30, 80, 400])("stay few over %i hours", (hours) => {
		expect(spanning(hours)).toBeGreaterThan(1);
		expect(spanning(hours)).toBeLessThanOrEqual(7);
	});
});
