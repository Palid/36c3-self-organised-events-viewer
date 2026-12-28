import { detailOf, TYPE_LABEL } from "./fields";
import { languageName } from "./languages";
import { nextInRoom, overlapsWith } from "./query";
import {
	endOf,
	endsOnLaterDay,
	formatEnd,
	formatLength,
	formatSpan,
	formatTime,
	formatWithDay,
	minutesUntil,
	statusOf,
} from "./time";
import type { FieldDef, Session } from "./types";

export const typeName = (s: Session): string =>
	`${TYPE_LABEL[s.type]} ${s.type === "official" && s.format === "Talk" ? "talk" : "session"}`;

export const titleIsLong = (title: string): boolean => title.length > 60;

export const timeRange = (
	s: Session,
	shownDay = s.day,
): { from: string; to: string } => ({
	from:
		s.day === shownDay
			? formatTime(s.start)
			: `Day ${s.day}, ${formatWithDay(s.start)}`,
	to: formatEnd(s),
});

export const startLabel = (s: Session, shownDay: number): string =>
	s.day === shownDay ? formatTime(s.start) : formatWithDay(s.start);

export const otherDayRange = (s: Session, shownDay: number): string => {
	if (s.day === shownDay) return "";
	const { from, to } = timeRange(s, shownDay);
	return `${from} to ${to}`;
};

export const stateLabel = (s: Session, now: Date): string => {
	const status = statusOf(s, now);
	if (status === "over") return "Finished";
	return status === "live"
		? `${formatLength(minutesUntil(endOf(s), now))} left`
		: `Starts in ${formatSpan(minutesUntil(s.start, now))}`;
};

const inWords = new Intl.ListFormat("en-GB");

export const languagesLabel = (s: Session): string =>
	inWords.format(s.languages.map(languageName)) || "Language not given";

export const roomLabel = (s: Session): string => s.room || "No room given";

export const facts = (
	s: Session,
	available: FieldDef[],
): { label: string; value: string }[] =>
	available
		.filter(
			(f) =>
				f.more &&
				!f.inHeadline &&
				!(f.key === "format" && s.format === "Other"),
		)
		.map((f) => ({ label: f.label, value: detailOf(f, s) }))
		.filter(({ value }) => value !== "");

export const overlapRows = (
	s: Session,
	saved: Session[],
): { id: string; time: string; title: string }[] =>
	overlapsWith(s, saved).map((other) => {
		const { from, to } = timeRange(other);
		const spansDays = endsOnLaterDay(s) || endsOnLaterDay(other);
		const start =
			spansDays && other.day !== s.day ? formatWithDay(other.start) : from;
		return { id: other.id, time: `${start} to ${to}`, title: other.title };
	});

export const nextRows = (
	s: Session,
	sessions: Session[],
): { id: string; time: string; title: string }[] =>
	nextInRoom(s, sessions).map((next) => ({
		id: next.id,
		time: formatTime(next.start),
		title: next.title,
	}));

export const saveLabel = (title: string): string => `Save: ${title}`;

export const saveWord = (saved: boolean): string => (saved ? "Saved" : "Save");

export const hubLabel = (title: string): string => `Open on the hub: ${title}`;

export const detailsLabel = (title: string): string => `Details: ${title}`;
