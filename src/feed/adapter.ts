import * as v from "valibot";
import { normalizeLanguages } from "../core/languages";
import { plainText, readMarkdown } from "../core/markdown";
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
const NO_LENGTH = "does not end after it starts";
const TOO_LONG = "lasts longer than the whole congress";
const OUTSIDE = "outside the congress days";
const LISTED_TWICE = "listed twice";
const UNREADABLE = "unreadable entry";

const SHORTEST_DESCRIPTION = 15;

const TYPES = new Map<string, SessionType>([
	["official", "official"],
	["assembly", "assembly"],
	["sos", "sos"],
]);

const FORMATS = new Map<string, string>([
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

const lengthOfEvent = ({ days }: FeedConference): number =>
	Math.max(...days.map(({ end }) => Date.parse(end))) -
	Math.min(...days.map(({ start }) => Date.parse(start)));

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
	if (flags.includes("DO_NOT_RECORD")) return false;
	const recording = rooms.find(({ guid }) => guid === room.guid)?.features
		.recording;
	return recording ? recording === "RECORD_BY_DEFAULT" : null;
};

const nameOf = (
	list: { slug: string; name: string }[],
	slug: string,
): string | undefined => {
	const names = list
		.filter((item) => item.slug === slug)
		.map(({ name }) => name);
	return names.find((name) => name !== "") ?? names[0];
};

const languagesOf = (codes: string[]): string[] =>
	normalizeLanguages(codes).filter((code) => code !== "");

const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

const normalAddress = (address: string): string =>
	URL.canParse(address) ? new URL(address).href : address;

const flat = (text: string): string =>
	plainText(text)
		.replace(/https?:\/\/\S*(?:[^\s\p{P}]|\/)/giu, normalAddress)
		.replace(/\s+/g, " ")
		.toLowerCase();

const linksOf = (text: string): Set<string> => {
	const links = new Set<string>();
	JSON.stringify(readMarkdown(text), (key, value) => {
		if (key === "href") links.add(normalAddress(value));
		return value;
	});
	return links;
};

const hasLinksOf = (kept: string, dropped: string): boolean => {
	const links = linksOf(kept);
	return [...linksOf(dropped)].every((link) => links.has(link));
};

const textsOf = ({
	description: { en, de },
	abstract,
}: FeedEvent): Pick<WireSession, "description" | "abstract"> => {
	const description = [en, de].find(hasWords) ?? "";
	if (!hasWords(abstract)) return description ? { description } : {};
	// Some hosts fill the description with ".", "(see abstract)" or the like.
	const isFiller =
		description.length < SHORTEST_DESCRIPTION &&
		abstract.length > description.length;
	if (
		!isFiller &&
		flat(description).includes(flat(abstract)) &&
		hasLinksOf(description, abstract)
	) {
		return { description };
	}
	return (isFiller || flat(abstract).includes(flat(description))) &&
		hasLinksOf(abstract, description)
		? { description: abstract }
		: { description, abstract };
};

const toSession = (
	conference: FeedConference,
	event: FeedEvent,
	day: number,
): WireSession => {
	const trackSlug = event.track.slug;
	const track = nameOf(conference.tracks, trackSlug) ?? trackSlug;
	const host = nameOf(conference.meta.assemblies, event.meta.assembly);
	return {
		id: event.guid,
		title: event.title,
		...(event.subtitle && { subtitle: event.subtitle }),
		...textsOf(event),
		start: event.start,
		minutes: minutesBetween(new Date(event.start), new Date(event.end)),
		day,
		room: event.room.name || event.location.name,
		type: TYPES.get(event.meta.kind) ?? "other",
		languages: languagesOf(event.languages),
		speakers: [...new Set(event.participants.map(({ name }) => name))],
		...(track && { track, trackSlug }),
		recorded: recordedOf(conference, event),
		interpretations: languagesOf(event.interpretations),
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
	const longest = lengthOfEvent(conference);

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
		const length = Date.parse(event.end) - Date.parse(event.start);
		if (length <= 0) skip(NO_LENGTH);
		else if (length > longest) skip(TOO_LONG);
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
			tracks: conference.tracks.filter(({ name }) => name !== ""),
			skipped,
			sessions: [...sessions.values()].sort(
				(a, b) =>
					Date.parse(a.start) - Date.parse(b.start) ||
					a.title.localeCompare(b.title, "en"),
			),
		},
	};
}
