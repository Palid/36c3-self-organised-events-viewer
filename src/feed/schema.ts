import * as v from "valibot";
import { formatIsoDate } from "../core/time";

const text = v.pipe(v.string(), v.trim());
const filled = v.pipe(text, v.nonEmpty());
const notBlank = v.pipe(
	v.string(),
	v.check((value) => value.trim() !== ""),
);
const timestamp = v.pipe(
	v.string(),
	v.isoTimestamp(),
	v.check((value) => !Number.isNaN(Date.parse(value))),
);

// Without the slashes a browser reads "https:page" as a path on the current site.
const webAddress = v.pipe(
	text,
	v.check((value) => /^https?:\/\//i.test(value) && URL.canParse(value)),
);

const UNDECIDED = new Set([
	"to be decided",
	"to be defined",
	"to be determined at time of event",
	"will be confirmed",
	"angabe folgt",
]);
const place = v.pipe(
	text,
	v.transform((name) =>
		/^t\.?b\.?[ad]\.?$/i.test(name) || UNDECIDED.has(name.toLowerCase())
			? ""
			: name,
	),
);

const optionalText = v.fallback(text, "");
const optionalPlace = v.fallback(place, "");

// Every entry has its own fallback, so anything that is no object reads as an empty one.
const optionalObject = <Entries extends v.ObjectEntries>(entries: Entries) =>
	v.nullish(v.pipe(v.unknown(), v.transform(Object), v.object(entries)), {});

const listOf = <Item extends v.GenericSchema>(item: Item) =>
	v.pipe(
		v.fallback(v.array(v.unknown()), []),
		v.transform((entries) =>
			entries.flatMap((entry) => {
				const parsed = v.safeParse(item, entry);
				return parsed.success ? [parsed.output] : [];
			}),
		),
	);

// An entry without a readable name stays, nameless, so that it differs from an unknown slug.
const namesBySlug = listOf(v.object({ slug: filled, name: optionalText }));

const day = v.pipe(
	v.object({
		index: v.number(),
		date: v.fallback(v.pipe(v.string(), v.isoDate()), ""),
		start: timestamp,
		end: timestamp,
	}),
	v.transform((fields) => ({
		...fields,
		date: fields.date || formatIsoDate(new Date(fields.start)),
	})),
);

export const feedSchema = v.object({
	schedule: v.object({
		version: v.fallback(v.string(), ""),
		conference: v.object({
			days: v.pipe(v.array(day), v.nonEmpty()),
			tracks: namesBySlug,
			rooms: listOf(
				v.object({
					guid: filled,
					features: optionalObject({ recording: optionalText }),
				}),
			),
			meta: optionalObject({ assemblies: namesBySlug }),
		}),
		events: v.array(v.unknown()),
	}),
});

export const eventSchema = v.object({
	guid: notBlank,
	title: filled,
	start: timestamp,
	end: timestamp,
	url: webAddress,
	subtitle: optionalText,
	abstract: optionalText,
	description: optionalObject({ en: optionalText, de: optionalText }),
	languages: listOf(text),
	participants: listOf(v.object({ name: filled })),
	room: optionalObject({ name: optionalPlace, guid: optionalText }),
	location: optionalObject({ name: optionalPlace }),
	track: optionalObject({ slug: optionalText }),
	interpretations: listOf(text),
	flags: listOf(text),
	type: optionalText,
	meta: optionalObject({ kind: optionalText, assembly: optionalText }),
});

export const labelSchema = optionalObject({
	title: optionalText,
	guid: optionalText,
});

export type FeedConference = v.InferOutput<
	typeof feedSchema
>["schedule"]["conference"];
export type FeedEvent = v.InferOutput<typeof eventSchema>;
