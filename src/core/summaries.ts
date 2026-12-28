import {
	activeFieldState,
	DEFAULT_FIELDS,
	emptyToday,
	fieldNoun,
} from "./fields";
import { ALL_TYPES, inLanguageGroup } from "./query";
import type {
	FieldDef,
	FieldState,
	Filters,
	LanguageGroup,
	Session,
	SessionType,
} from "./types";

export const LONG_LIST = 10;

export const facetSummary = (
	chosen: string[],
	label: (value: string) => string,
): { text: string; set: boolean } => {
	const [only] = chosen;
	if (only === undefined) return { text: "Any", set: false };
	return {
		text: chosen.length === 1 ? label(only) : `${chosen.length} chosen`,
		set: true,
	};
};

export const scopeLabel = (
	searchKeys: string[],
	available: FieldDef[],
): string => {
	const searchable = available.filter((f) => !f.usesSaved);
	const searched = searchable.filter((f) => searchKeys.includes(f.key));
	if (searched.length === searchable.length) return "In all fields";
	const [only] = searched;
	return only && searched.length === 1
		? `In ${fieldNoun(only)}`
		: `In ${searched.length} fields`;
};

export const filtersDirty = (
	filters: Filters,
	filterKeys: string[],
	startLanguages: Filters["languages"],
): boolean =>
	filters.showFinished ||
	filterKeys.some((key) => Boolean(filters.facets[key]?.length)) ||
	(Object.keys(ALL_TYPES) as SessionType[]).some(
		(type) => !filters.types[type],
	) ||
	(Object.keys(startLanguages) as LanguageGroup[]).some(
		(group) => filters.languages[group] !== startLanguages[group],
	);

export const fieldsMoved = (
	state: FieldState,
	available: FieldDef[],
): boolean => {
	const current = activeFieldState(state, available);
	const start = activeFieldState(DEFAULT_FIELDS, available);
	return (["show", "search", "filter"] as const).some((use) =>
		available.some(
			({ key }) => current[use].includes(key) !== start[use].includes(key),
		),
	);
};

export const languageCounts = (
	pool: Session[],
): Record<LanguageGroup, number> => {
	const count = (group: LanguageGroup) =>
		pool.filter((s) => inLanguageGroup(s, group)).length;
	return { en: count("en"), de: count("de"), other: count("other") };
};

export const typeCounts = (pool: Session[]): Record<SessionType, number> => {
	const count = (type: SessionType) =>
		pool.filter((s) => s.type === type).length;
	return {
		official: count("official"),
		assembly: count("assembly"),
		sos: count("sos"),
		other: count("other"),
	};
};

export const matchingOptions = <T extends { label: string }>(
	options: T[],
	typed: string,
): T[] => {
	const wanted = typed.trim().toLowerCase();
	return options.filter(({ label }) => label.toLowerCase().includes(wanted));
};

export interface FieldRow {
	key: string;
	label: string;
	note: string;
	show: boolean;
	search: boolean;
	filter: boolean;
	canSearch: boolean;
	canFilter: boolean;
	showName: string;
	searchName: string;
	filterName: string;
}

export const fieldRows = (
	available: FieldDef[],
	state: FieldState,
	daySessions: Session[],
	saved?: Session[],
): { name: string; rows: FieldRow[] }[] => {
	const row = (f: FieldDef): FieldRow => ({
		key: f.key,
		label: f.label,
		note: emptyToday(f, daySessions, saved) ? "empty today" : "",
		show: state.show.includes(f.key),
		search: state.search.includes(f.key),
		filter: state.filter.includes(f.key),
		canSearch: !f.usesSaved,
		canFilter: Boolean(f.values),
		showName: `${f.label} as a table column`,
		searchName: `Search in ${f.label}`,
		filterName: `Filter by ${f.label}`,
	});
	return [
		{ name: "Session", rows: available.filter((f) => !f.more).map(row) },
		{ name: "More fields", rows: available.filter((f) => f.more).map(row) },
	];
};
