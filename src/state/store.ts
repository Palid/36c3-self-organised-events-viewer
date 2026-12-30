import {
	batch,
	computed,
	effect,
	type ReadonlySignal,
	type Signal,
	signal,
} from "@preact/signals";
import { dayPhase, nearestDayWithSessions, sessionsOnDay } from "../core/days";
import {
	activeFieldState,
	availableFields,
	DEFAULT_FIELDS,
	FIELDS,
	fieldByKey,
	toggleField,
} from "../core/fields";
import { readsGerman } from "../core/languages";
import {
	type EmptyFix,
	type EmptyState,
	type EmptyStep,
	emptyState,
	type Outcome,
} from "../core/messages";
import {
	countOverlaps,
	type Overlap,
	overlapOf,
	overlapZones,
} from "../core/overlaps";
import {
	BY_TIME,
	clearFilter,
	DEFAULT_FILTERS,
	type Group,
	groupForList,
	groupForTable,
	nextSort,
	overlapsWith,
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
// Unsaved from the overlaps in the details, where their rows stay until the details show something else.
const unsavedInDetails: Signal<ReadonlySet<string>> = signal(new Set());
export const detailsUndo: Signal<readonly string[]> = signal([]);
// The same for the saved view, until it is left.
const keptInSaved: Signal<ReadonlySet<string>> = signal(new Set());
export const savedViewUndo: Signal<{
	keep: string;
	ids: readonly string[];
} | null> = signal(null);
export const comparing: Signal<boolean> = signal(false);
export const compareTarget: Signal<string | null> = signal(null);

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
const filtersInUse = (all: Filters): Filters =>
	FIELDS.filter(
		(f) => f.values && !activeFields.value.filter.includes(f.key),
	).reduce((narrowed, f) => clearFilter(narrowed, f.key), all);
const activeFilters: ReadonlySignal<Filters> = computed(() =>
	filtersInUse(filters.value),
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
const sessionsOn = (index: number): Session[] =>
	schedule.value ? sessionsOnDay(schedule.value, index, now.value) : [];
export const daySessions: ReadonlySignal<Session[]> = computed(() =>
	sessionsOn(day.value),
);
export const looking: ReadonlySignal<boolean> = computed(
	() => searchText.value.trim() !== "" || savedOnly.value,
);
export const savedSessions: ReadonlySignal<Session[]> = computed(() =>
	sessions.value.filter((s) => saved.value.has(s.id)),
);
export const query: ReadonlySignal<QueryResult> = computed(() =>
	runQuery({
		sessions: daySessions.value,
		now: now.value,
		text: searchText.value,
		searchFields: activeFields.value.search,
		allFields: available.value.map((f) => f.key),
		filters: activeFilters.value,
		saved: savedSessions.value,
		...(savedOnly.value && {
			savedOnly: new Set([...saved.value, ...keptInSaved.value]),
		}),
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
	groupForTable(
		query.value.visible,
		now.value,
		activeSort.value,
		savedSessions.value,
	),
);
const roomsIn = (chosen: Filters): string[] =>
	timelineRooms(chosen.facets.room ?? []);
export const planRooms: ReadonlySignal<string[]> = computed(() =>
	roomsIn(activeFilters.value),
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
		: daySessions.value.filter((s) =>
				passesFilters(s, activeFilters.value, savedSessions.value),
			),
);
const gridCount: ReadonlySignal<number> = computed(
	() =>
		gridMatches.value.filter((s) => planRooms.value.includes(s.room)).length,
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
const otherDay: ReadonlySignal<number | null> = computed(() =>
	schedule.value
		? nearestDayWithSessions(sessions.value, schedule.value.days, day.value)
		: null,
);

interface Choices {
	day: number;
	view: View;
	searchText: string;
	savedOnly: boolean;
	searchFields: string[];
	filters: Filters;
}

const STEPS: Record<EmptyStep, (choices: Choices) => Choices> = {
	"go-to-day": (c) => ({ ...c, day: otherDay.value ?? c.day }),
	"show-list": (c) => ({ ...c, view: "list" }),
	"main-halls": (c) => ({ ...c, filters: clearFilter(c.filters, "room") }),
	"search-every-field": (c) => ({
		...c,
		searchFields: available.value.map((f) => f.key),
	}),
	"widen-filters": (c) => ({ ...c, filters: widenFilters(c.filters) }),
	"show-all": (c) => ({
		...c,
		searchText: "",
		savedOnly: false,
		filters: widenFilters(c.filters),
	}),
	"show-finished": (c) => ({
		...c,
		filters: { ...c.filters, showFinished: true },
	}),
};

const choicesAfter = (fix: EmptyFix): Choices =>
	fix.reduce((choices, step) => STEPS[step](choices), {
		day: day.value,
		view: view.value,
		searchText: searchText.value,
		savedOnly: savedOnly.value,
		searchFields: activeFields.value.search,
		filters: filters.value,
	});

const outcomeOf = (fix: EmptyFix): Outcome => {
	const next = choicesAfter(fix);
	const inUse = filtersInUse(next.filters);
	const plan = next.view === "plan";
	const rooms = roomsIn(inUse);
	const shows = (showFinished: boolean) =>
		runQuery({
			sessions: sessionsOn(next.day),
			now: now.value,
			text: next.searchText,
			searchFields: next.searchFields,
			allFields: next.searchFields,
			filters: { ...inUse, showFinished },
			...(next.savedOnly && { savedOnly: saved.value }),
		}).visible.some((s) => !plan || rooms.includes(s.room));
	// The grid shows finished sessions without being asked.
	const grid = plan && layout.value === "desktop";
	if (shows(grid || inUse.showFinished)) return "sessions";
	return shows(true) ? "finished" : null;
};

export const emptyScreen: ReadonlySignal<EmptyState | null> = computed(() =>
	emptyState({
		grid: showsGrid.value,
		day: day.value,
		phase: dayPhase(daySessions.value, now.value),
		text: searchText.value,
		savedOnly: savedOnly.value,
		visible: (showsGrid.value ? gridMatches.value : query.value.visible).length,
		hiddenByFilters: query.value.hiddenByFilters,
		foundElsewhere: query.value.foundElsewhere,
		gridHeight: timeline.value.height,
		gridMatches: gridCount.value,
		matchesWithFinished: gridMatches.value.length > 0,
		cardGroups:
			layout.value === "phone" && view.value === "plan"
				? planCardGroups.value.length
				: null,
		roomsChosen: (activeFilters.value.facets.room?.length ?? 0) > 0,
		otherDay: otherDay.value,
		outcome: outcomeOf,
	}),
);
export const shownCount: ReadonlySignal<number> = computed(() => {
	if (showsGrid.value) return gridCount.value;
	return view.value === "plan"
		? planCardGroups.value.flatMap((group) => group.sessions).length
		: query.value.visible.length;
});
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
export const planZones = computed(() =>
	overlapZones(daySessions.value.filter((s) => saved.value.has(s.id))),
);
export const savedOverlaps: ReadonlySignal<ReadonlyMap<string, Overlap>> =
	computed(
		() =>
			new Map(
				savedSessions.value
					.map((s) => [s.id, overlapOf(s, savedSessions.value)] as const)
					.filter(([, overlap]) => overlap.others.length),
			),
	);
export const detailsOverlaps: ReadonlySignal<Session[]> = computed(() => {
	const session = current.value;
	if (!session) return [];
	return overlapsWith(
		session,
		sessions.value.filter(
			(s) => saved.value.has(s.id) || unsavedInDetails.value.has(s.id),
		),
	);
});
export const savedClashes: ReadonlySignal<ReadonlyMap<string, number>> =
	computed(() => countOverlaps(savedSessions.value, savedSessions.value));
// Belongs to one save in this tab, with the count at that moment.
export const newClash: Signal<{ id: string; count: number } | null> =
	signal(null);
// The session whose overlaps are pointed out right after a star in a list saved it.
const justSaved: Signal<string | null> = signal(null);
export const justSavedOverlap = computed(() => {
	const session = savedSessions.value.find((s) => s.id === justSaved.value);
	const overlap = session && savedOverlaps.value.get(session.id);
	return session && overlap ? { session, overlap } : null;
});
const shownBeforeSave: Signal<number | null> = signal(null);
// Saving a session or removing it says nothing about the number of sessions, unless the number changes with it.
export const countIsNews: ReadonlySignal<boolean> = computed(
	() => shownCount.value !== shownBeforeSave.value,
);
// Once the number has changed, a return to the earlier one is news too.
countIsNews.subscribe((isNews) => {
	if (isNews) shownBeforeSave.value = null;
});
let savedBefore = saved.peek();
saved.subscribe((ids) => {
	newClash.value = null;
	if ([...savedBefore].some((id) => !ids.has(id))) justSaved.value = null;
	savedBefore = ids;
	// A session that is saved again stops being a kept row, so that a star elsewhere cannot bring the row back.
	const kept = [...unsavedInDetails.peek()].filter((id) => !ids.has(id));
	if (kept.length < unsavedInDetails.peek().size) {
		unsavedInDetails.value = new Set(kept);
	}
	const undo = detailsUndo.peek();
	if (undo.length && undo.every((id) => ids.has(id))) detailsUndo.value = [];
	const stillKept = [...keptInSaved.peek()].filter((id) => !ids.has(id));
	if (stillKept.length < keptInSaved.peek().size) {
		keptInSaved.value = new Set(stillKept);
	}
	const keeping = savedViewUndo.peek();
	if (
		keeping &&
		(!ids.has(keeping.keep) || keeping.ids.every((id) => ids.has(id)))
	) {
		savedViewUndo.value = null;
	}
});
const savedViewPlace: ReadonlySignal<string> = computed(() =>
	JSON.stringify([savedOnly.value, view.value, day.value]),
);
let comparedPlace = "";
savedViewPlace.subscribe((place) => {
	batch(() => {
		justSaved.value = null;
		keptInSaved.value = new Set();
		savedViewUndo.value = null;
		if (place !== comparedPlace) {
			comparing.value = false;
			compareTarget.value = null;
		}
	});
});
const currentId: ReadonlySignal<string | undefined> = computed(
	() => current.value?.id,
);
currentId.subscribe(() => {
	batch(() => {
		unsavedInDetails.value = new Set();
		detailsUndo.value = [];
	});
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

export function toggleSavedInList(id: string): void {
	toggleSaved(id);
	if (!saved.value.has(id)) return;
	justSaved.value = id;
}

export function dismissJustSaved(): void {
	justSaved.value = null;
}

export function toggleSavedInView(id: string): void {
	if (view.value === "list" && saved.value.has(id)) {
		keptInSaved.value = new Set([...keptInSaved.value, id]);
	}
	toggleSaved(id);
}

export function toggleSavedInDetails(id: string): void {
	if (saved.value.has(id)) {
		unsavedInDetails.value = new Set([...unsavedInDetails.value, id]);
	}
	toggleSavedInView(id);
}

export function unsaveInDetails(ids: string[]): void {
	batch(() => {
		detailsUndo.value = ids;
		unsavedInDetails.value = new Set([...unsavedInDetails.value, ...ids]);
		if (view.value === "list") {
			keptInSaved.value = new Set([...keptInSaved.value, ...ids]);
		}
		shownBeforeSave.value = shownCount.value;
		saved.value = new Set([...saved.value].filter((id) => !ids.includes(id)));
	});
}

export function undoInDetails(): void {
	shownBeforeSave.value = shownCount.value;
	saved.value = new Set([...saved.value, ...detailsUndo.value]);
}

export function unsaveInView(keep: string, ids: string[]): void {
	batch(() => {
		savedViewUndo.value = { keep, ids };
		keptInSaved.value = new Set([...keptInSaved.value, ...ids]);
		shownBeforeSave.value = shownCount.value;
		saved.value = new Set([...saved.value].filter((id) => !ids.includes(id)));
	});
}

export function undoInView(): void {
	shownBeforeSave.value = shownCount.value;
	saved.value = new Set([...saved.value, ...(savedViewUndo.value?.ids ?? [])]);
}

export function compareSaved(id: string): void {
	batch(() => {
		setView("list");
		selectedId.value = null;
		const session = sessions.value.find((s) => s.id === id);
		if (session) day.value = session.day;
		savedOnly.value = true;
		jumpSpy.value = "";
		comparedPlace = savedViewPlace.value;
		comparing.value = true;
		compareTarget.value = id;
	});
}

export function compareShown(): void {
	compareTarget.value = null;
}

export function leaveCompare(): void {
	batch(() => {
		savedOnly.value = false;
		jumpSpy.value = "";
	});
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

export function setShowFinished(on: boolean): void {
	filters.value = { ...filters.value, showFinished: on };
}

export function resetFilters(): void {
	batch(() => {
		languagesChosen.value = false;
		filters.value = { ...DEFAULT_FILTERS, languages: startLanguages.value };
	});
}

function chooseFilters(next: Filters): void {
	const { languages } = filters.value;
	batch(() => {
		if (
			(Object.keys(languages) as LanguageGroup[]).some(
				(group) => languages[group] !== next.languages[group],
			)
		) {
			languagesChosen.value = true;
		}
		filters.value = next;
	});
}

export function showAllFilters(): void {
	chooseFilters(widenFilters(filters.value));
}

export function applyFix(fix: EmptyFix): void {
	const next = choicesAfter(fix);
	const finished = outcomeOf(fix) === "finished";
	batch(() => {
		if (next.day !== day.value) selectDay(next.day);
		if (next.view !== view.value) setView(next.view);
		if (fix.includes("search-every-field")) searchEveryField();
		searchText.value = next.searchText;
		savedOnly.value = next.savedOnly;
		chooseFilters(
			finished ? { ...next.filters, showFinished: true } : next.filters,
		);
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
	setFieldUse(
		"search",
		activeFields.value.show.filter((key) => !fieldByKey(key).usesSaved),
	);
}

export function searchEveryField(): void {
	setFieldUse(
		"search",
		available.value.filter((f) => !f.usesSaved).map((f) => f.key),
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
