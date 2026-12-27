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
	v.record(v.string(), v.fallback(strings, [])),
	v.transform((chosen) =>
		Object.fromEntries(
			Object.entries(chosen).filter(([key]) => FACET_KEYS.includes(key)),
		),
	),
);

const savedIds = v.pipe(
	v.array(v.unknown()),
	v.transform((ids) => ids.filter((id) => typeof id === "string")),
);

// A part that is missing or malformed takes its default and leaves the others alone.
const stored = ({ view, theme, fields, filters, saved }: Settings) =>
	v.object({
		version: v.literal(1),
		view: v.fallback(v.picklist(["list", "table", "plan"]), view),
		theme: v.fallback(v.nullable(v.picklist(["light", "dark"])), theme),
		fields: v.fallback(
			v.object({
				show: v.fallback(fieldKeys, fields.show),
				search: v.fallback(fieldKeys, fields.search),
				filter: v.fallback(fieldKeys, fields.filter),
			}),
			fields,
		),
		filters: v.fallback(
			v.object({
				languages: v.fallback(
					v.object({
						en: v.fallback(v.boolean(), filters.languages.en),
						de: v.fallback(v.boolean(), filters.languages.de),
						other: v.fallback(v.boolean(), filters.languages.other),
					}),
					filters.languages,
				),
				types: v.fallback(
					v.object({
						official: v.fallback(v.boolean(), filters.types.official),
						assembly: v.fallback(v.boolean(), filters.types.assembly),
						sos: v.fallback(v.boolean(), filters.types.sos),
						other: v.fallback(v.boolean(), filters.types.other),
					}),
					filters.types,
				),
				facets: v.fallback(facets, filters.facets),
				showFinished: v.fallback(v.boolean(), filters.showFinished),
			}),
			filters,
		),
		saved: v.fallback(savedIds, saved),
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

// Saved sessions are shared between open tabs, so what is stored wins.
export function sharedSaved(raw: string | null, own: Settings): string[] {
	const stored = new Set(parseSettings(raw, own).saved);
	const same =
		stored.size === own.saved.length && own.saved.every((id) => stored.has(id));
	return same ? own.saved : [...stored];
}
