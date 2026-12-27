import type {
	Payload,
	Schedule,
	SkippedEntry,
	Snapshot,
	Track,
	WireDay,
	WireSession,
} from "./types";

type Check = (value: unknown) => boolean;
type Shape<T> = { [K in keyof Required<T>]: Check };

const TYPES: unknown[] = ["official", "assembly", "sos", "other"];

const isText: Check = (value) => typeof value === "string";
const isDate: Check = (value) => !Number.isNaN(Date.parse(String(value)));
const maybe =
	(check: Check): Check =>
	(value) =>
		value === undefined || check(value);
const listOf =
	(check: Check): Check =>
	(value) =>
		Array.isArray(value) && value.every(check);
const shaped =
	<T>(shape: Shape<T>): Check =>
	(value) =>
		typeof value === "object" &&
		value !== null &&
		Object.entries<Check>(shape).every(([key, check]) =>
			check((value as Record<string, unknown>)[key]),
		);

const isSession = shaped<WireSession>({
	id: isText,
	title: isText,
	subtitle: maybe(isText),
	description: maybe(isText),
	abstract: maybe(isText),
	start: isDate,
	minutes: Number.isFinite,
	day: Number.isFinite,
	room: isText,
	type: (value) => TYPES.includes(value),
	languages: listOf(isText),
	speakers: listOf(isText),
	track: maybe(isText),
	trackSlug: maybe(isText),
	recorded: (value) => value === null || typeof value === "boolean",
	interpretations: listOf(isText),
	format: isText,
	host: maybe(isText),
	url: isText,
});

const isWire = shaped<Payload>({
	version: (value) => value === 1,
	days: listOf(
		shaped<WireDay>({
			index: Number.isFinite,
			date: isDate,
			start: isDate,
			end: isDate,
		}),
	),
	tracks: listOf(shaped<Track>({ slug: isText, name: isText })),
	skipped: listOf(shaped<SkippedEntry>({ label: isText, reason: isText })),
	sessions: listOf(isSession),
});

export const isPayload = (value: unknown): value is Payload =>
	isWire(value) && (value as Payload).sessions.length > 0;

export const SNAPSHOT_PATH = "/sessions-snapshot.json";

const isWireSnapshot = shaped<Snapshot>({
	generatedAt: isDate,
	etag: isText,
	feedVersion: isText,
	payload: isPayload,
});

export const isSnapshot = (value: unknown): value is Snapshot =>
	isWireSnapshot(value);

export const reviveSchedule = (payload: Payload): Schedule => ({
	days: payload.days.map((day) => ({
		...day,
		start: new Date(day.start),
		end: new Date(day.end),
	})),
	tracks: payload.tracks,
	skipped: payload.skipped,
	sessions: payload.sessions.map((s) => ({ ...s, start: new Date(s.start) })),
});
