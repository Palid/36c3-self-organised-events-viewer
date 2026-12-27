import * as v from "valibot";
import { normalizeLanguages } from "../core/languages";
import { minutesBetween } from "../core/time";
import type {
	Payload,
	SessionType,
	SkippedEntry,
	WireSession,
} from "../core/types";
import {
	eventSchema,
	type FeedConference,
	type FeedEvent,
	feedSchema,
	labelSchema,
} from "./schema";

const NO_TITLE = "no title";
const NO_TIME = "no start or end time";
const NO_LINK = "no link to the hub";
const ENDS_EARLY = "ends before it starts";
const OUTSIDE = "outside the congress days";
const LISTED_TWICE = "listed twice";
const UNREADABLE = "unreadable entry";

const TYPES = new Map<string | null | undefined, SessionType>([
	["official", "official"],
	["assembly", "assembly"],
	["sos", "sos"],
]);

const FORMATS = new Map<string | null | undefined, string>([
	["TALK", "Talk"],
	["WORKSHOP", "Workshop"],
	["CONCERT", "Concert"],
	["CEREMONY", "Ceremony"],
]);

export type AdapterResult =
	| { ok: true; payload: Payload; feedVersion: string }
	| { ok: false; reason: string };

const labelOf = (entry: unknown, position: number): string => {
	const { title, guid } = v.parse(labelSchema, entry);
	return title || guid || `Entry ${position}`;
};

const reasonFor = (issues: v.BaseIssue<unknown>[]): string => {
	const broken = new Set(issues.map((issue) => issue.path?.[0].key));
	if (broken.has("title")) return NO_TITLE;
	if (broken.has("start") || broken.has("end")) return NO_TIME;
	if (broken.has("url")) return NO_LINK;
	return UNREADABLE;
};

const dayOf = (
	{ days }: FeedConference,
	{ start }: FeedEvent,
): number | undefined => {
	const time = Date.parse(start);
	return days.find(
		(day) => Date.parse(day.start) <= time && time < Date.parse(day.end),
	)?.index;
};

const recordedOf = (
	{ rooms }: FeedConference,
	{ flags, room }: FeedEvent,
): boolean | null => {
	if (flags?.includes("DO_NOT_RECORD")) return false;
	const recording = rooms.find(({ guid }) => guid === room?.guid)?.features
		?.recording;
	return recording ? recording === "RECORD_BY_DEFAULT" : null;
};

const nameOf = (
	list: { slug: string; name: string }[],
	slug: string | null | undefined,
): string | undefined => list.find((item) => item.slug === slug)?.name;

const toSession = (
	conference: FeedConference,
	event: FeedEvent,
	day: number,
): WireSession => {
	const description =
		event.description?.en || event.description?.de || event.abstract;
	const trackSlug = event.track?.slug;
	const host = nameOf(conference.meta.assemblies, event.meta?.assembly);
	return {
		id: event.guid,
		title: event.title,
		...(event.subtitle && { subtitle: event.subtitle }),
		...(description && { description }),
		start: event.start,
		minutes: minutesBetween(new Date(event.start), new Date(event.end)),
		day,
		room: event.room?.name || event.location?.name || "",
		type: TYPES.get(event.meta?.kind) ?? "other",
		languages: normalizeLanguages(event.languages),
		speakers: [...new Set(event.participants.map(({ name }) => name))],
		...(trackSlug && {
			track: nameOf(conference.tracks, trackSlug) ?? trackSlug,
			trackSlug,
		}),
		recorded: recordedOf(conference, event),
		interpretations: normalizeLanguages(event.interpretations),
		format: FORMATS.get(event.type) ?? "Other",
		...(host && { host }),
		url: event.url,
	};
};

export function toPayload(feed: unknown): AdapterResult {
	const envelope = v.safeParse(feedSchema, feed);
	if (!envelope.success) {
		const path = v.getDotPath(envelope.issues[0]);
		return {
			ok: false,
			reason: path ? `unreadable feed: ${path}` : "unreadable feed",
		};
	}
	const { conference, events, version } = envelope.output.schedule;

	const sessions = new Map<string, WireSession>();
	const skipped: SkippedEntry[] = [];
	for (const [index, entry] of events.entries()) {
		const skip = (reason: string) =>
			skipped.push({ label: labelOf(entry, index + 1), reason });

		const parsed = v.safeParse(eventSchema, entry);
		if (!parsed.success) {
			skip(reasonFor(parsed.issues));
			continue;
		}
		const event = parsed.output;
		const day = dayOf(conference, event);
		if (Date.parse(event.end) < Date.parse(event.start)) skip(ENDS_EARLY);
		else if (day === undefined) skip(OUTSIDE);
		else if (sessions.has(event.guid)) skip(LISTED_TWICE);
		else sessions.set(event.guid, toSession(conference, event, day));
	}
	if (sessions.size === 0) return { ok: false, reason: "no readable session" };

	return {
		ok: true,
		feedVersion: version,
		payload: {
			version: 1,
			days: conference.days,
			tracks: conference.tracks,
			skipped,
			sessions: [...sessions.values()].sort(
				(a, b) =>
					Date.parse(a.start) - Date.parse(b.start) ||
					a.title.localeCompare(b.title, "en"),
			),
		},
	};
}
