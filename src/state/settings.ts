import * as v from "valibot";
import { FIELDS } from "../core/fields";
import type { Settings } from "../core/types";

export const SETTINGS_KEY = "sessions-settings";

const onlyKnown = (keys: string[], known: string[]): string[] => [
	...new Set(keys.filter((key) => known.includes(key))),
];

const FIELD_KEYS = FIELDS.map((field) => field.key);
// Languages and types have their own filters, so they never have a facet.
const FACET_KEYS = FIELDS.filter(
	(field) => field.values && !field.ownSection,
).map((field) => field.key);

const strings = v.array(v.string());
const fieldKeys = v.pipe(
	strings,
	v.transform((keys) => onlyKnown(keys, FIELD_KEYS)),
);
const facets = v.pipe(
	v.record(v.string(), strings),
	v.transform((chosen) =>
		Object.fromEntries(
			Object.entries(chosen).filter(([key]) => FACET_KEYS.includes(key)),
		),
	),
);

// Each default is what a part that is missing from the stored value becomes.
const stored = ({ view, theme, fields, filters, saved }: Settings) =>
	v.object({
		version: v.literal(1),
		view: v.optional(v.picklist(["list", "table", "plan"]), view),
		theme: v.optional(v.nullable(v.picklist(["light", "dark"])), theme),
		fields: v.optional(
			v.object({
				show: v.optional(fieldKeys, fields.show),
				search: v.optional(fieldKeys, fields.search),
				filter: v.optional(fieldKeys, fields.filter),
			}),
			{},
		),
		filters: v.optional(
			v.object({
				languages: v.optional(
					v.object({
						en: v.optional(v.boolean(), filters.languages.en),
						de: v.optional(v.boolean(), filters.languages.de),
						other: v.optional(v.boolean(), filters.languages.other),
					}),
					{},
				),
				types: v.optional(
					v.object({
						official: v.optional(v.boolean(), filters.types.official),
						assembly: v.optional(v.boolean(), filters.types.assembly),
						sos: v.optional(v.boolean(), filters.types.sos),
						other: v.optional(v.boolean(), filters.types.other),
					}),
					{},
				),
				facets: v.optional(facets, filters.facets),
				showFinished: v.optional(v.boolean(), filters.showFinished),
			}),
			{},
		),
		saved: v.optional(strings, saved),
	});

export function parseSettings(
	raw: string | null,
	fallback: Settings,
): Settings {
	try {
		// Nothing stored reads as "null", which the schema rejects.
		return v.parse(stored(fallback), JSON.parse(String(raw)));
	} catch {
		return fallback;
	}
}

export function serializeSettings(settings: Settings): string {
	return JSON.stringify(settings);
}
