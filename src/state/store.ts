import {
	batch,
	computed,
	effect,
	type ReadonlySignal,
	type Signal,
	signal,
} from "@preact/signals";
import { sessionsOnDay } from "../core/days";
import {
	activeFieldState,
	availableFields,
	DEFAULT_FIELDS,
	FIELDS,
	fieldByKey,
	toggleField,
} from "../core/fields";
import { readsGerman } from "../core/languages";
import { countOverlaps } from "../core/overlaps";
import {
	BY_TIME,
	clearFilter,
	DEFAULT_FILTERS,
	type Group,
	groupForList,
	groupForTable,
	nextSort,
	passesFilters,
	type QueryResult,
	runQuery,
	type Sort,
	widenFilters,
} from "../core/query";
import { filtersDirty } from "../core/summaries";
import { statusOf } from "../core/time";
import { layoutTimeline, type Timeline, timelineRooms } from "../core/timeline";
import type {
	DataStatus,
	FieldContext,
	FieldDef,
	FieldState,
	Filters,
	LanguageGroup,
	Layout,
	Schedule,
	Session,
	SessionType,
	Settings,
	Theme,
	View,
} from "../core/types";

export const schedule: Signal<Schedule | null> = signal(null);
export const dataStatus: Signal<DataStatus> = signal({
	phase: "loading",
	dataAt: null,
	problem: null,
});

export const now: Signal<Date> = signal(new Date());
export const layout: Signal<Layout> = signal("desktop");
export const systemTheme: Signal<Theme> = signal("light");

export const view: Signal<View> = signal("list");
export const theme: Signal<Theme | null> = signal(null);
export const fields: Signal<FieldState> = signal(DEFAULT_FIELDS);
export const startLanguages: Signal<Filters["languages"]> = signal(
	DEFAULT_FILTERS.languages,
);
export const filters: Signal<Filters> = signal(DEFAULT_FILTERS);
export const languagesChosen: Signal<boolean> = signal(false);
export const saved: Signal<ReadonlySet<string>> = signal(new Set());

export const day: Signal<number> = signal(1);
export const searchText: Signal<string> = signal("");
export const selectedId: Signal<string | null> = signal(null);

export const savedOnly: Signal<boolean> = signal(false);
export const sort: Signal<Sort> = signal(BY_TIME);
export const nowExpanded: Signal<boolean> = signal(false);
export const fieldsPanelOpen: Signal<boolean> = signal(false);
export const viewMenuOpen: Signal<boolean> = signal(false);
export const filtersOpen: Signal<boolean> = signal(false);
export const skippedOpen: Signal<boolean> = signal(false);
export const openFacet: Signal<string> = signal("");
export const facetSearch: Signal<Readonly<Record<string, string>>> = signal({});
export const jumpSpy: Signal<string> = signal("");

export const sessions: ReadonlySignal<Session[]> = computed(
	() => schedule.value?.sessions ?? [],
);
export const fieldContext: ReadonlySignal<FieldContext> = computed(() => ({
	tracks: schedule.value?.tracks ?? [],
}));
export const available: ReadonlySignal<FieldDef[]> = computed(() =>
	availableFields(sessions.value),
);
export const activeFields: ReadonlySignal<FieldState> = computed(() =>
	activeFieldState(fields.value, available.value),
);
export const activeFilters: ReadonlySignal<Filters> = computed(() =>
	FIELDS.filter(
		(f) => f.values && !activeFields.value.filter.includes(f.key),
	).reduce((narrowed, f) => clearFilter(narrowed, f.key), filters.value),
);
export const filtersMoved: ReadonlySignal<boolean> = computed(() => {
	const keys = activeFields.value.filter;
	const byLanguage = keys.some(
		(key) => fieldByKey(key).ownSection === "languages",
	);
	// Without the Language filter every language is on, which can differ from the start but leaves nothing to reset.
	return filtersDirty(
		byLanguage
			? activeFilters.value
			: { ...activeFilters.value, languages: startLanguages.value },
		keys,
		startLanguages.value,
	);
});
export const daySessions: ReadonlySignal<Session[]> = computed(() =>
	schedule.value ? sessionsOnDay(schedule.value, day.value, now.value) : [],
);
export const looking: ReadonlySignal<boolean> = computed(
	() => searchText.value.trim() !== "" || savedOnly.value,
);
export const query: ReadonlySignal<QueryResult> = computed(() =>
	runQuery({
		sessions: daySessions.value,
		now: now.value,
		text: searchText.value,
		searchFields: activeFields.value.search,
		allFields: available.value.map((f) => f.key),
		filters: activeFilters.value,
		...(savedOnly.value && { savedOnly: saved.value }),
	}),
);
export const countPool: ReadonlySignal<Session[]> = computed(() =>
	activeFilters.value.showFinished
		? daySessions.value
		: daySessions.value.filter((s) => statusOf(s, now.value) !== "over"),
);
export const listGroups: ReadonlySignal<Group[]> = computed(() =>
	groupForList(query.value.visible, now.value, {
		first: layout.value === "desktop" ? 4 : 3,
		expanded: nowExpanded.value || looking.value,
		dayOver: schedule.value?.days.some(
			({ index, end }) => index === day.value && end <= now.value,
		),
	}),
);
export const activeSort: ReadonlySignal<Sort> = computed(() =>
	layout.value === "desktop" ? sort.value : BY_TIME,
);
export const tableGroups: ReadonlySignal<Group[]> = computed(() =>
	groupForTable(query.value.visible, now.value, activeSort.value),
);
export const planRooms: ReadonlySignal<string[]> = computed(() =>
	timelineRooms(activeFilters.value.facets.room ?? []),
);
export const timeline: ReadonlySignal<Timeline> = computed(() =>
	layoutTimeline(
		daySessions.value,
		planRooms.value,
		schedule.value?.days.find(({ index }) => index === day.value)?.start,
	),
);
// While browsing, the query also leaves out finished sessions. No filter excludes those, so the grid counts them as matches.
export const gridMatches: ReadonlySignal<Session[]> = computed(() =>
	looking.value
		? query.value.visible
		: daySessions.value.filter((s) => passesFilters(s, activeFilters.value)),
);
// The grid counts finished sessions as matches, and the List would hide them.
export const listAddsFinished: ReadonlySignal<boolean> = computed(
	() => gridMatches.value.length > 0 && query.value.visible.length === 0,
);
export const showsGrid: ReadonlySignal<boolean> = computed(
	() => layout.value === "desktop" && view.value === "plan",
);
export const planCardGroups: ReadonlySignal<Group[]> = computed(() =>
	groupForTable(
		query.value.visible.filter((s) => planRooms.value.includes(s.room)),
		now.value,
	),
);
export const shownCount: ReadonlySignal<number> = computed(() =>
	view.value === "plan"
		? planCardGroups.value.flatMap((group) => group.sessions).length
		: query.value.visible.length,
);
// What the visitor chose to see, without the clock, the data and the saved sessions, which change by themselves.
export const listChoices: ReadonlySignal<string> = computed(() =>
	JSON.stringify([
		view.value,
		day.value,
		searchText.value.trim(),
		savedOnly.value,
		filters.value,
		fields.value.search,
		fields.value.filter,
	]),
);
const selected: ReadonlySignal<Session | undefined> = computed(() =>
	sessions.value.find((s) => s.id === selectedId.value),
);
const firstRowId: Signal<string | undefined> = signal(undefined);
let firstRowChoices: string | undefined;
// Kept until the visitor chooses something else, so that the details do not change while someone reads or uses them.
effect(() => {
	if (selected.value || layout.value !== "desktop" || view.value !== "list") {
		firstRowId.value = undefined;
		return;
	}
	const kept = sessions.value.some((s) => s.id === firstRowId.peek());
	if (kept && listChoices.value === firstRowChoices) return;
	const first = listGroups.value.flatMap((g) => g.sessions)[0]?.id;
	// An empty list has no first row to take, so the session stays until the list has one again.
	firstRowChoices = first && listChoices.value;
	if (first || !kept) firstRowId.value = first;
});
export const current: ReadonlySignal<Session | null> = computed(
	() =>
		selected.value ??
		sessions.value.find((s) => s.id === firstRowId.value) ??
		null,
);
export const detailsOpen: ReadonlySignal<boolean> = computed(
	() => current.value !== null,
);
export const savedSessions: ReadonlySignal<Session[]> = computed(() =>
	sessions.value.filter((s) => saved.value.has(s.id)),
);
export const savedOverlaps: ReadonlySignal<ReadonlyMap<string, number>> =
	computed(() => countOverlaps(sessions.value, savedSessions.value));
export const savedClashes: ReadonlySignal<ReadonlyMap<string, number>> =
	computed(() => countOverlaps(savedSessions.value, savedSessions.value));
// The desktop grid also shows the sessions that do not match, as outlines.
const sessionsOnScreen = (): Session[] => {
	if (view.value !== "plan") return query.value.visible;
	return layout.value === "desktop"
		? daySessions.value.filter((s) => planRooms.value.includes(s.room))
		: planCardGroups.value.flatMap((group) => group.sessions);
};
export const shownClashes: ReadonlySignal<number> = computed(() =>
	savedOnly.value
		? sessionsOnScreen().filter((s) => savedClashes.value.has(s.id)).length
		: 0,
);
// Belongs to one save in this tab, with the count at that moment.
export const newClash: Signal<{ id: string; count: number } | null> =
	signal(null);
const shownBeforeSave: Signal<number | null> = signal(null);
// Saving a session or removing it says nothing about the number of sessions, unless the number changes with it.
export const countIsNews: ReadonlySignal<boolean> = computed(
	() => shownCount.value !== shownBeforeSave.value,
);
// Once the number has changed, a return to the earlier one is news too.
countIsNews.subscribe((isNews) => {
	if (isNews) shownBeforeSave.value = null;
});
saved.subscribe(() => {
	newClash.value = null;
});
listChoices.subscribe(() => {
	newClash.value = null;
	shownBeforeSave.value = null;
});
export const resolvedTheme: ReadonlySignal<Theme> = computed(
	() => theme.value ?? systemTheme.value,
);

export function selectDay(index: number): void {
	batch(() => {
		day.value = index;
		jumpSpy.value = "";
		nowExpanded.value = false;
	});
}

export function setView(next: View): void {
	batch(() => {
		view.value = next;
		jumpSpy.value = "";
		fieldsPanelOpen.value = false;
		viewMenuOpen.value = false;
		if (next !== "list") selectedId.value = null;
		if (next === "plan") sort.value = BY_TIME;
	});
}

export function showList(): void {
	batch(() => {
		if (listAddsFinished.value) setShowFinished(true);
		setView("list");
	});
}

export function setSearch(text: string): void {
	searchText.value = text;
}

export function openSession(id: string): void {
	batch(() => {
		selectedId.value = id;
		const session = sessions.value.find((s) => s.id === id);
		if (session && !daySessions.value.includes(session)) {
			day.value = session.day;
		}
	});
}

export function closeSession(): void {
	selectedId.value = null;
}

export function toggleSaved(id: string): void {
	const next = new Set(saved.value);
	if (!next.delete(id)) next.add(id);
	shownBeforeSave.value = shownCount.value;
	saved.value = next;
	const count = savedClashes.value.get(id);
	if (count) newClash.value = { id, count };
}

export function toggleSavedOnly(): void {
	batch(() => {
		savedOnly.value = !savedOnly.value;
		jumpSpy.value = "";
	});
}

export function startWithLanguages(browserLanguages: readonly string[]): void {
	batch(() => {
		startLanguages.value = {
			...DEFAULT_FILTERS.languages,
			de: readsGerman(browserLanguages),
		};
		resetFilters();
	});
}

export function toggleLanguage(group: LanguageGroup): void {
	const { languages } = filters.value;
	batch(() => {
		languagesChosen.value = true;
		filters.value = {
			...filters.value,
			languages: { ...languages, [group]: !languages[group] },
		};
	});
}

export function toggleType(type: SessionType): void {
	const { types } = filters.value;
	filters.value = {
		...filters.value,
		types: { ...types, [type]: !types[type] },
	};
}

export function toggleFacetValue(key: string, value: string): void {
	const { facets } = filters.value;
	const chosen = facets[key] ?? [];
	filters.value = {
		...filters.value,
		facets: {
			...facets,
			[key]: chosen.includes(value)
				? chosen.filter((v) => v !== value)
				: [...chosen, value],
		},
	};
}

export function clearFacet(key: string): void {
	filters.value = clearFilter(filters.value, key);
}

export function setShowFinished(on: boolean): void {
	filters.value = { ...filters.value, showFinished: on };
}

export function resetFilters(): void {
	batch(() => {
		languagesChosen.value = false;
		filters.value = { ...DEFAULT_FILTERS, languages: startLanguages.value };
	});
}

export function showAllFilters(): void {
	batch(() => {
		if (Object.values(filters.value.languages).includes(false)) {
			languagesChosen.value = true;
		}
		filters.value = widenFilters(filters.value);
	});
}

function addFinishedIfNothingElse(): void {
	// The grid shows finished sessions without being asked.
	if (listAddsFinished.value && !showsGrid.value) setShowFinished(true);
}

export function showMainHalls(): void {
	batch(() => {
		clearFacet("room");
		addFinishedIfNothingElse();
	});
}

export function showEverything(): void {
	batch(() => {
		searchText.value = "";
		savedOnly.value = false;
		showAllFilters();
		addFinishedIfNothingElse();
	});
}

function setFieldUse(use: keyof FieldState, keys: string[]): void {
	const active = activeFields.value[use];
	// A field that is empty in the whole feed keeps its stored choice for when the feed fills it.
	const inactive = fields.value[use].filter((key) => !active.includes(key));
	fields.value = { ...fields.value, [use]: [...keys, ...inactive] };
}

export function toggleFieldUse(use: keyof FieldState, key: string): void {
	batch(() => {
		const active = activeFields.value;
		setFieldUse(use, toggleField(active, use, key)[use]);
		const switchedOn = use === "filter" && !active.filter.includes(key);
		if (switchedOn && !fieldByKey(key).ownSection) openFacet.value = key;
	});
}

export function resetFields(): void {
	fields.value = DEFAULT_FIELDS;
}

export function searchOnlyTableFields(): void {
	setFieldUse("search", activeFields.value.show);
}

export function searchEveryField(): void {
	setFieldUse(
		"search",
		available.value.map((f) => f.key),
	);
}

export function sortBy(key: string): void {
	sort.value = nextSort(sort.value, key);
}

export function sortByTime(): void {
	sort.value = BY_TIME;
}

export function expandNow(): void {
	nowExpanded.value = true;
}

export function toggleTheme(): void {
	theme.value = resolvedTheme.value === "dark" ? "light" : "dark";
}

export function toggleFieldsPanel(): void {
	fieldsPanelOpen.value = !fieldsPanelOpen.value;
}

export function closeFieldsPanel(): void {
	fieldsPanelOpen.value = false;
}

export function toggleViewMenu(): void {
	viewMenuOpen.value = !viewMenuOpen.value;
}

export function closeViewMenu(): void {
	viewMenuOpen.value = false;
}

export function openFilters(): void {
	filtersOpen.value = true;
}

export function closeFilters(): void {
	filtersOpen.value = false;
}

export function openSkipped(): void {
	skippedOpen.value = true;
}

export function closeSkipped(): void {
	skippedOpen.value = false;
}

export function toggleFacet(key: string): void {
	openFacet.value = openFacet.value === key ? "" : key;
}

export function setFacetSearch(key: string, text: string): void {
	facetSearch.value = { ...facetSearch.value, [key]: text };
}

export function setJumpSpy(label: string): void {
	jumpSpy.value = label;
}

export function applySettings(settings: Settings): void {
	batch(() => {
		view.value = settings.view;
		theme.value = settings.theme;
		fields.value = settings.fields;
		filters.value = settings.filters;
		languagesChosen.value = settings.languagesChosen;
		saved.value = new Set(settings.saved);
	});
}

export function currentSettings(): Settings {
	return {
		version: 1,
		view: view.value,
		theme: theme.value,
		fields: fields.value,
		filters: filters.value,
		languagesChosen: languagesChosen.value,
		saved: [...saved.value],
	};
}
