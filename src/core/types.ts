export type SessionType = "official" | "assembly" | "sos" | "other";
export type Status = "over" | "live" | "upcoming";
export type LanguageGroup = "en" | "de" | "other";
export type View = "list" | "table" | "plan";
export type Theme = "light" | "dark";
export type Layout = "desktop" | "phone";

export interface Session {
	id: string;
	title: string;
	subtitle?: string;
	description?: string;
	abstract?: string;
	start: Date;
	minutes: number;
	day: number;
	room: string;
	type: SessionType;
	languages: string[];
	speakers: string[];
	track?: string;
	trackSlug?: string;
	recorded: boolean | null;
	interpretations: string[];
	format: string;
	host?: string;
	url: string;
}

export type WireSession = Omit<Session, "start"> & { start: string };

export interface WireDay {
	index: number;
	date: string;
	start: string;
	end: string;
}

export interface Track {
	slug: string;
	name: string;
}

export interface SkippedEntry {
	label: string;
	reason: string;
}

export interface Payload {
	version: 1;
	days: WireDay[];
	tracks: Track[];
	skipped: SkippedEntry[];
	sessions: WireSession[];
}

export interface Snapshot {
	generatedAt: string;
	etag: string;
	feedVersion: string;
	payload: Payload;
}

export interface Day {
	index: number;
	date: string;
	start: Date;
	end: Date;
}

export interface Schedule {
	days: Day[];
	tracks: Track[];
	skipped: SkippedEntry[];
	sessions: Session[];
}

export interface Filters {
	languages: Record<LanguageGroup, boolean>;
	types: Record<SessionType, boolean>;
	facets: Record<string, string[]>;
	showFinished: boolean;
}

export interface FieldState {
	show: string[];
	search: string[];
	filter: string[];
}

export interface Settings {
	version: 1;
	view: View;
	theme: Theme | null;
	fields: FieldState;
	filters: Filters;
	languagesChosen: boolean;
	saved: string[];
}

export interface UrlState {
	day: number | null;
	view: View | null;
	text: string;
	session: string | null;
}

export type DataProblem = "offline" | "challenged" | "failed" | "invalid";

export interface DataStatus {
	phase: "loading" | "ready" | "failed";
	dataAt: Date | null;
	problem: DataProblem | null;
}

export interface FieldContext {
	tracks: Track[];
}

export interface FieldDef {
	key: string;
	label: string;
	noun?: string;
	cell: (s: Session, saved?: Session[]) => string;
	// Says something about a session only next to the saved ones, so there is nothing to search in it.
	usesSaved?: boolean;
	values?: (s: Session, saved?: Session[]) => string[];
	options?: string[];
	orderOptions?: (values: string[], context: FieldContext) => string[];
	optionLabel?: (value: string) => string;
	swatch?: (value: string, context: FieldContext) => string;
	searchText?: (s: Session) => string;
	sortValue?: (s: Session, saved?: Session[]) => number | string;
	firstDirection?: -1;
	detail?: (s: Session) => string;
	width: number;
	minWidth: number;
	rank: number;
	more?: boolean;
	inHeadline?: boolean;
	ownSection?: "languages" | "types";
}
