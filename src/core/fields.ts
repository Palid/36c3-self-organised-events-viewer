import { trackClass } from "./colours";
import { languageName } from "./languages";
import { overlapOf } from "./overlaps";
import { overlapsWith } from "./query";
import { firstText, searchableText } from "./texts";
import { formatLength, formatTime, TIME_ZONE } from "./time";
import type { FieldDef, FieldState, Session, SessionType } from "./types";

export const TYPE_LABEL: Record<SessionType, string> = {
	official: "Official",
	assembly: "Assembly",
	sos: "Self-organized",
	other: "Other",
};
export const MAIN_HALLS = ["access", "distribute", "fork", "inspect", "modify"];

const DAY_PARTS = [
	"Before 12:00",
	"12:00 to 15:00",
	"15:00 to 18:00",
	"After 18:00",
] as const;
const LENGTHS = [
	"Up to 30 min",
	"31 to 60 min",
	"61 min to 2 h",
	"Over 2 h",
] as const;
const RECORDING = ["Recorded", "Not recorded", "Not stated"] as const;
const OVERLAP = ["Overlaps", "No overlap"] as const;
const FORMATS = ["Talk", "Workshop", "Concert", "Ceremony", "Other"];

const dayPart = (s: Session): string => {
	const hour = Number(formatTime(s.start).slice(0, 2));
	// After midnight still counts as the evening.
	if (hour < 6) return DAY_PARTS[3];
	return DAY_PARTS[hour < 12 ? 0 : hour < 15 ? 1 : hour < 18 ? 2 : 3];
};

const lengthOf = (s: Session): string =>
	LENGTHS[s.minutes <= 30 ? 0 : s.minutes <= 60 ? 1 : s.minutes <= 120 ? 2 : 3];

const longDate = new Intl.DateTimeFormat("en-GB", {
	weekday: "long",
	day: "numeric",
	month: "long",
	timeZone: TIME_ZONE,
});

export const knownFirst = (values: string[], known: string[]): string[] => [
	...known.filter((v) => values.includes(v)),
	...values
		.filter((v) => !known.includes(v))
		.sort((a, b) => a.localeCompare(b)),
];

export const FIELDS: FieldDef[] = [
	{
		key: "title",
		label: "Title",
		width: 38,
		minWidth: 300,
		rank: 1,
		cell: (s) => s.title,
	},
	{
		key: "date",
		label: "Date",
		width: 9,
		minWidth: 96,
		rank: 2,
		cell: (s) => formatTime(s.start),
		values: (s) => [dayPart(s)],
		options: [...DAY_PARTS],
		searchText: (s) =>
			`Day ${s.day} ${longDate.format(s.start)} ${formatTime(s.start)}`,
		sortValue: (s) => s.start.getTime(),
	},
	{
		key: "type",
		label: "Type",
		width: 12,
		minWidth: 124,
		rank: 6,
		ownSection: "types",
		cell: (s) => TYPE_LABEL[s.type],
		values: (s) => [TYPE_LABEL[s.type]],
	},
	{
		key: "duration",
		label: "Duration",
		width: 11,
		minWidth: 128,
		rank: 4,
		cell: (s) => formatLength(s.minutes),
		values: (s) => [lengthOf(s)],
		options: [...LENGTHS],
		sortValue: (s) => s.minutes,
	},
	{
		key: "room",
		label: "Room",
		width: 15,
		minWidth: 150,
		rank: 3,
		cell: (s) => s.room,
		values: (s) => (s.room ? [s.room] : []),
		orderOptions: (values) => knownFirst(values, MAIN_HALLS),
	},
	{
		key: "subtitle",
		label: "Subtitle",
		width: 20,
		minWidth: 180,
		rank: 8,
		cell: (s) => s.subtitle ?? "",
	},
	{
		key: "description",
		label: "Description",
		width: 27,
		minWidth: 230,
		rank: 7,
		cell: firstText,
		searchText: searchableText,
	},
	{
		key: "language",
		label: "Language",
		width: 9,
		minWidth: 96,
		rank: 5,
		more: true,
		inHeadline: true,
		ownSection: "languages",
		cell: (s) => s.languages.map((code) => code.toUpperCase()).join(" "),
		values: (s) => s.languages,
		optionLabel: languageName,
		searchText: (s) => s.languages.map(languageName).join(" "),
	},
	{
		key: "speakers",
		label: "Speakers",
		width: 17,
		minWidth: 170,
		rank: 9,
		more: true,
		cell: (s) => s.speakers.join(", "),
		values: (s) => s.speakers,
	},
	{
		key: "track",
		label: "Track",
		width: 17,
		minWidth: 196,
		rank: 10,
		more: true,
		cell: (s) => s.track ?? "",
		values: (s) => (s.track ? [s.track] : []),
		orderOptions: (values, { tracks }) =>
			knownFirst(
				values,
				tracks.map((track) => track.name),
			),
		swatch: (value, { tracks }) => {
			const track = tracks.find(({ name }) => name === value);
			return track ? trackClass(track.slug) : "";
		},
	},
	{
		key: "recording",
		label: "Recording",
		width: 11,
		minWidth: 124,
		rank: 11,
		more: true,
		cell: (s) => (s.recorded === null ? "" : RECORDING[s.recorded ? 0 : 1]),
		values: (s) => [RECORDING[s.recorded === null ? 2 : s.recorded ? 0 : 1]],
		options: [...RECORDING],
		detail: (s) => {
			if (s.recorded === null) return "";
			return s.recorded ? "Recorded, watch it later" : "Not recorded, be there";
		},
	},
	{
		key: "interpretations",
		label: "Translated into",
		noun: "translation",
		width: 13,
		minWidth: 150,
		rank: 12,
		more: true,
		cell: (s) => s.interpretations.map(languageName).join(", "),
		values: (s) => s.interpretations,
		optionLabel: languageName,
	},
	{
		key: "format",
		label: "Format",
		width: 10,
		minWidth: 110,
		rank: 13,
		more: true,
		cell: (s) => s.format,
		values: (s) => [s.format],
		options: FORMATS,
	},
	{
		key: "host",
		label: "Hosted by",
		noun: "host",
		width: 15,
		minWidth: 150,
		rank: 14,
		more: true,
		cell: (s) => s.host ?? "",
		values: (s) => (s.host ? [s.host] : []),
	},
	{
		key: "overlap",
		label: "Overlap",
		width: 26,
		minWidth: 250,
		rank: 3.5,
		usesSaved: true,
		cell: (s, saved = []) => {
			const { others, share } = overlapOf(s, saved);
			if (!others.length) return "";
			return saved.some(({ id }) => id === s.id) ? share : `${share} if saved`;
		},
		sortValue: (s, saved = []) => overlapOf(s, saved).minutes || "",
		firstDirection: -1,
		values: (s, saved = []) => [OVERLAP[overlapsWith(s, saved).length ? 0 : 1]],
		options: [...OVERLAP],
	},
];

export const fieldByKey = (key: string): FieldDef => {
	const field = FIELDS.find((f) => f.key === key);
	if (!field) throw new Error(`Unknown field: ${key}`);
	return field;
};

export const fieldNoun = (f: FieldDef): string =>
	f.noun ?? f.label.toLowerCase();

export const TABLE_ORDER: FieldDef[] = [
	fieldByKey("date"),
	...FIELDS.filter((f) => f.key !== "date"),
];

export const DEFAULT_FIELDS: FieldState = {
	show: ["date", "title", "type", "duration", "room", "description", "overlap"],
	search: [
		"title",
		"subtitle",
		"description",
		"room",
		"speakers",
		"track",
		"host",
	],
	filter: ["type", "language", "duration", "room", "track", "recording"],
};

export const searchTextOf = (f: FieldDef, s: Session): string =>
	(f.searchText ?? f.cell)(s);

export const sortValueOf = (
	f: FieldDef,
	s: Session,
	saved?: Session[],
): number | string =>
	f.sortValue ? f.sortValue(s, saved) : f.cell(s).toLowerCase();

export const detailOf = (f: FieldDef, s: Session): string =>
	(f.detail ?? f.cell)(s);

export const availableFields = (sessions: Session[]): FieldDef[] =>
	sessions.length
		? FIELDS.filter(
				(f) =>
					f.key === "title" ||
					f.usesSaved ||
					sessions.some((s) => f.cell(s) !== ""),
			)
		: FIELDS;

export const activeFieldState = (
	state: FieldState,
	available: FieldDef[],
): FieldState => {
	const keys = available.map((f) => f.key);
	const searchable = available.filter((f) => !f.usesSaved).map((f) => f.key);
	const filterable = available.filter((f) => f.values).map((f) => f.key);
	const orTitle = (active: string[]) => (active.length ? active : ["title"]);
	return {
		show: orTitle(state.show.filter((key) => keys.includes(key))),
		search: orTitle(state.search.filter((key) => searchable.includes(key))),
		filter: state.filter.filter((key) => filterable.includes(key)),
	};
};

export const emptyToday = (
	f: FieldDef,
	daySessions: Session[],
	saved?: Session[],
): boolean =>
	daySessions.length > 0 && daySessions.every((s) => f.cell(s, saved) === "");

export const visibleColumns = (
	show: string[],
	availableWidth = Infinity,
): FieldDef[] => {
	let left = availableWidth;
	const fits = TABLE_ORDER.filter((f) => show.includes(f.key))
		.sort((a, b) => a.rank - b.rank)
		.filter((f, i) => {
			left -= f.minWidth;
			return i === 0 || left >= 0;
		});
	return TABLE_ORDER.filter((f) => fits.includes(f));
};

export const toggleField = (
	state: FieldState,
	use: keyof FieldState,
	key: string,
): FieldState => {
	const on = state[use].includes(key);
	if (on && use !== "filter" && state[use].length === 1) return state;
	return {
		...state,
		[use]: on ? state[use].filter((k) => k !== key) : [...state[use], key],
	};
};
