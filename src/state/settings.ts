import * as v from "valibot";
import { FIELDS } from "../core/fields";
import { DEFAULT_FILTERS } from "../core/query";
import type { Filters, LanguageGroup, Settings } from "../core/types";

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
		languagesChosen: v.fallback(v.optional(v.boolean()), undefined),
		saved: v.fallback(savedIds, saved),
		overlapColumn: v.fallback(v.optional(v.boolean()), undefined),
	});

const differ = (a: Filters["languages"], b: Filters["languages"]): boolean =>
	(Object.keys(a) as LanguageGroup[]).some((group) => a[group] !== b[group]);

export function parseSettings(
	raw: string | null,
	fallback: Settings,
): Settings {
	try {
		// Nothing stored reads as "null", which the schema rejects.
		const { overlapColumn, ...settings } = v.parse(
			stored(fallback),
			JSON.parse(String(raw)),
		);
		const { filters } = settings;
		// Choices stored before there was an Overlap column cannot have switched it off.
		const fields =
			overlapColumn || settings.fields.show === fallback.fields.show
				? settings.fields
				: {
						...settings.fields,
						show: [...new Set([...settings.fields.show, "overlap"])],
					};
		// The first release stored the languages without saying whether the visitor had changed them.
		const languagesChosen =
			settings.languagesChosen ??
			differ(filters.languages, DEFAULT_FILTERS.languages);
		const { languages } = languagesChosen ? filters : fallback.filters;
		return {
			...settings,
			fields,
			languagesChosen,
			filters: { ...filters, languages },
		};
	} catch {
		return fallback;
	}
}

export function serializeSettings(settings: Settings): string {
	return JSON.stringify({ ...settings, overlapColumn: true });
}

// Saved sessions and the choice of languages are shared between open tabs, so what is stored wins.
export function sharedSettings(
	raw: string | null,
	own: Settings,
	startLanguages: Filters["languages"],
): Settings {
	const settings = parseSettings(raw, own);
	const { languagesChosen } = settings;
	const languages = languagesChosen
		? settings.filters.languages
		: startLanguages;
	const stored = new Set(settings.saved);
	const sameSaved =
		stored.size === own.saved.length && own.saved.every((id) => stored.has(id));
	const same =
		sameSaved &&
		languagesChosen === own.languagesChosen &&
		!differ(languages, own.filters.languages);
	if (same) return own;
	return {
		...own,
		filters: { ...own.filters, languages },
		languagesChosen,
		saved: sameSaved ? own.saved : [...stored],
	};
}
