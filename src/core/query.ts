import { fieldByKey, searchTextOf, sortValueOf } from "./fields";
import { firstText } from "./texts";
import { endOf, formatSpan, formatTime, minutesUntil, statusOf } from "./time";
import type {
	FieldContext,
	Filters,
	LanguageGroup,
	Session,
	SessionType,
} from "./types";

export const ALL_TYPES: Record<SessionType, boolean> = {
	official: true,
	assembly: true,
	sos: true,
	other: true,
};
export const ALL_LANGUAGES: Record<LanguageGroup, boolean> = {
	en: true,
	de: true,
	other: true,
};
export const DEFAULT_FILTERS: Filters = {
	languages: { en: true, de: false, other: true },
	types: ALL_TYPES,
	facets: {},
	showFinished: false,
};
export const NO_FILTERS: Filters = {
	languages: ALL_LANGUAGES,
	types: ALL_TYPES,
	facets: {},
	showFinished: false,
};

export const inLanguageGroup = (s: Session, group: LanguageGroup): boolean =>
	group === "other"
		? s.languages.length === 0 ||
			s.languages.some((code) => code !== "en" && code !== "de")
		: s.languages.includes(group);

export const matchesSearch = (
	s: Session,
	query: string,
	fieldKeys: string[],
): boolean => {
	const text = fieldKeys
		.map((key) => searchTextOf(fieldByKey(key), s))
		.join("\n")
		.toLowerCase();
	return query
		.toLowerCase()
		.split(/\s/)
		.every((word) => text.includes(word));
};

export const passesFilters = (
	s: Session,
	filters: Filters,
	saved?: Session[],
): boolean =>
	filters.types[s.type] &&
	(Object.keys(filters.languages) as LanguageGroup[]).some(
		(group) => filters.languages[group] && inLanguageGroup(s, group),
	) &&
	Object.entries(filters.facets).every(([key, chosen]) => {
		if (!chosen.length) return true;
		const values = fieldByKey(key).values?.(s, saved);
		return values?.some((value) => chosen.includes(value)) ?? false;
	});

// The store clears the filters not in use before each query, so nothing stays hidden without a visible reason.
export const clearFilter = (filters: Filters, key: string): Filters => {
	const own = fieldByKey(key).ownSection;
	if (own === "types") return { ...filters, types: ALL_TYPES };
	if (own === "languages") return { ...filters, languages: ALL_LANGUAGES };
	return { ...filters, facets: { ...filters.facets, [key]: [] } };
};

export const widenFilters = (filters: Filters): Filters => ({
	...filters,
	languages: ALL_LANGUAGES,
	types: ALL_TYPES,
	facets: {},
});

export interface Query {
	sessions: Session[];
	now: Date;
	text: string;
	searchFields: string[];
	allFields: string[];
	filters: Filters;
	savedOnly?: ReadonlySet<string>;
	saved?: Session[];
}

export interface QueryResult {
	visible: Session[];
	hiddenByFilters: number;
	foundElsewhere: number;
}

export const runQuery = ({
	sessions,
	now,
	text,
	searchFields,
	allFields,
	filters,
	savedOnly,
	saved,
}: Query): QueryResult => {
	const searching = text.trim() !== "";
	const looking = searching || savedOnly !== undefined;
	const candidates = sessions.filter((s) => !savedOnly || savedOnly.has(s.id));
	// Finished sessions are hidden while browsing, never while searching.
	const found = candidates.filter(
		(s) =>
			(looking || filters.showFinished || statusOf(s, now) !== "over") &&
			matchesSearch(s, text, searchFields),
	);
	const visible = found.filter((s) => passesFilters(s, filters, saved));
	return {
		visible,
		hiddenByFilters: looking ? found.length - visible.length : 0,
		foundElsewhere:
			searching && !found.length
				? candidates.filter((s) => matchesSearch(s, text, allFields)).length
				: 0,
	};
};

export interface Sort {
	key: string;
	direction: 1 | -1;
}

export const BY_TIME: Sort = { key: "date", direction: 1 };

export const nextSort = (sort: Sort, key: string): Sort => {
	const first = fieldByKey(key).firstDirection ?? 1;
	return {
		key,
		direction: sort.key === key && sort.direction === first ? -first : first,
	} as Sort;
};

const byStart = (a: Session, b: Session) =>
	a.start.getTime() - b.start.getTime();

export const sortSessions = (
	sessions: Session[],
	{ key, direction }: Sort,
	saved?: Session[],
): Session[] => {
	const field = fieldByKey(key);
	return sessions.toSorted((a, b) => {
		const x = sortValueOf(field, a, saved);
		const y = sortValueOf(field, b, saved);
		if ((x === "") !== (y === "")) return x === "" ? 1 : -1;
		const order =
			typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
		// Stryker disable next-line ArithmeticOperator: dividing by 1 or -1 gives the same order
		return order * direction || byStart(a, b);
	});
};

export interface Group {
	id: string;
	heading: string;
	note: string;
	sessions: Session[];
	more: number;
}

const DROP_IN = 120;

export const groupForList = (
	sessions: Session[],
	now: Date,
	options: {
		first?: number;
		expanded?: boolean;
		dayOver?: boolean | undefined;
	} = {},
): Group[] => {
	const { first = 4, expanded = false, dayOver = false } = options;
	const sorted = sessions.toSorted(byStart);
	// Most time left first, because you can still catch those; day-long sessions go last.
	const live = sorted
		.filter((s) => statusOf(s, now) === "live")
		.sort(
			(a, b) =>
				Number(a.minutes >= DROP_IN) - Number(b.minutes >= DROP_IN) ||
				endOf(b).getTime() - endOf(a).getTime(),
		);
	const fold = !expanded && live.length > first + 1;
	const groups: Group[] = [];
	if (live.length) {
		groups.push({
			id: "now",
			heading: "On now",
			note: "most time left first",
			sessions: fold ? live.slice(0, first) : live,
			more: fold ? live.length - first : 0,
		});
	}
	const upcoming = new Map<number, Session[]>();
	for (const s of sorted.filter((s) => statusOf(s, now) === "upcoming")) {
		const time = s.start.getTime();
		const list = upcoming.get(time);
		if (list) list.push(s);
		else upcoming.set(time, [s]);
	}
	for (const [time, list] of upcoming) {
		const date = new Date(time);
		groups.push({
			id: String(time),
			heading: formatTime(date),
			note: `in ${formatSpan(minutesUntil(date, now))}`,
			sessions: list,
			more: 0,
		});
	}
	const over = sorted.filter((s) => statusOf(s, now) === "over");
	if (over.length) {
		groups.push({
			id: "over",
			heading: "Finished",
			note: dayOver ? "" : "earlier today",
			sessions: over,
			more: 0,
		});
	}
	return groups;
};

export const groupForTable = (
	sessions: Session[],
	now: Date,
	sort: Sort = BY_TIME,
	saved?: Session[],
): Group[] => {
	const sorted = sortSessions(sessions, sort, saved);
	if (sort.key !== BY_TIME.key) {
		return sorted.length
			? [{ id: "all", heading: "", note: "", sessions: sorted, more: 0 }]
			: [];
	}
	const sections = [
		["now", "On now", "live"],
		["next", "Coming up", "upcoming"],
		["over", "Finished", "over"],
	] as const;
	return sections
		.map(([id, heading, status]) => ({
			id,
			heading,
			note: "",
			sessions: sorted.filter((s) => statusOf(s, now) === status),
			more: 0,
		}))
		.filter((group) => group.sessions.length);
};

export const facetOptions = (
	sessions: Session[],
	key: string,
	context: FieldContext,
	chosen: string[],
	saved?: Session[],
): { value: string; label: string; count: number; swatch: string }[] => {
	const field = fieldByKey(key);
	const { values: valuesOf } = field;
	if (!valuesOf) return [];
	const counts = new Map(chosen.map((value) => [value, 0]));
	for (const value of sessions.flatMap((s) => valuesOf(s, saved))) {
		counts.set(value, (counts.get(value) ?? 0) + 1);
	}
	const values = [...counts.keys()];
	const ordered =
		field.options?.filter((value) => counts.has(value)) ??
		field.orderOptions?.(values, context) ??
		values.sort((a, b) => a.localeCompare(b));
	return ordered.map((value) => ({
		value,
		label: field.optionLabel?.(value) ?? value,
		count: counts.get(value) ?? 0,
		swatch: field.swatch?.(value, context) ?? "",
	}));
};

export const overlapsWith = (s: Session, others: Session[]): Session[] =>
	others
		.filter((o) => o.id !== s.id && o.start < endOf(s) && endOf(o) > s.start)
		.sort(byStart);

export const nextInRoom = (
	s: Session,
	sessions: Session[],
	limit = 2,
): Session[] =>
	s.room
		? sessions
				.filter(
					(o) => o.room === s.room && o.day === s.day && o.start >= endOf(s),
				)
				.sort(byStart)
				.slice(0, limit)
		: [];

export const cardLine = (s: Session): string => s.subtitle || firstText(s);
