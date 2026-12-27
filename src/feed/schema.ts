import * as v from "valibot";

const text = v.pipe(v.string(), v.trim());
const notBlank = v.pipe(
	v.string(),
	v.check((value) => value.trim() !== ""),
);
const timestamp = v.pipe(
	v.string(),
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

export const feedSchema = v.object({
	schedule: v.object({
		version: v.nullish(v.string(), ""),
		conference: v.object({
			days: v.pipe(
				v.array(
					v.object({
						index: v.number(),
						date: v.string(),
						start: timestamp,
						end: timestamp,
					}),
				),
				v.nonEmpty(),
			),
			tracks: v.nullish(
				v.array(v.object({ slug: v.string(), name: v.string() })),
				[],
			),
			rooms: v.nullish(
				v.array(
					v.object({
						guid: v.string(),
						features: v.nullish(v.object({ recording: v.nullish(v.string()) })),
					}),
				),
				[],
			),
			meta: v.nullish(
				v.object({
					assemblies: v.nullish(
						v.array(v.object({ slug: v.string(), name: v.string() })),
						[],
					),
				}),
				{},
			),
		}),
		events: v.array(v.unknown()),
	}),
});

export const eventSchema = v.object({
	guid: notBlank,
	title: v.pipe(text, v.nonEmpty()),
	start: timestamp,
	end: timestamp,
	url: webAddress,
	subtitle: v.nullish(text),
	abstract: v.nullish(text),
	description: v.nullish(
		v.object({ en: v.nullish(text), de: v.nullish(text) }),
	),
	languages: v.nullish(v.array(v.string()), []),
	participants: v.nullish(v.array(v.object({ name: text })), []),
	room: v.nullish(v.object({ name: place, guid: v.string() })),
	location: v.nullish(v.object({ name: place })),
	track: v.nullish(v.object({ slug: v.string() })),
	interpretations: v.nullish(v.array(v.string()), []),
	flags: v.nullish(v.array(v.string())),
	type: v.nullish(v.string()),
	meta: v.nullish(
		v.object({
			kind: v.nullish(v.string()),
			assembly: v.nullish(v.string()),
		}),
	),
});

export const labelSchema = v.fallback(
	v.object({ title: v.fallback(text, ""), guid: v.fallback(text, "") }),
	{ title: "", guid: "" },
);

export type FeedConference = v.InferOutput<
	typeof feedSchema
>["schedule"]["conference"];
export type FeedEvent = v.InferOutput<typeof eventSchema>;
