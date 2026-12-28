import type { Session, Status } from "./types";

export const TIME_ZONE = "Europe/Berlin";
const clock = new Intl.DateTimeFormat("en-GB", {
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
	timeZone: TIME_ZONE,
});
// Swedish writes dates as 2026-12-27.
const isoDate = new Intl.DateTimeFormat("sv-SE", {
	dateStyle: "short",
	timeZone: TIME_ZONE,
});
const weekday = new Intl.DateTimeFormat("en-GB", {
	weekday: "short",
	timeZone: TIME_ZONE,
});

const DAY = 24 * 60;
const HALF_DAY = DAY / 2;
const DAY_CHANGE_MS = 6 * 3_600_000;

export const formatTime = (date: Date): string => clock.format(date);

export const formatWeekday = (date: Date): string => weekday.format(date);

export const formatIsoDate = (date: Date): string => isoDate.format(date);

// The offset has the sign of getTimezoneOffset: minutes, negative east of UTC.
export const matchesCongressTime = (
	date: Date,
	deviceOffset: number,
): boolean =>
	new Date(date.getTime() - deviceOffset * 60_000)
		.toISOString()
		.startsWith(`${formatIsoDate(date)}T${formatTime(date)}`);

export const formatSpan = (minutes: number): string => {
	if (minutes < 60) return `${minutes} min`;
	const rest = minutes % 60;
	return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
};

export const formatLength = (minutes: number): string => {
	if (minutes < DAY) return formatSpan(minutes);
	const days = Math.floor(minutes / DAY);
	const rest = minutes % DAY;
	return `${days} ${days === 1 ? "day" : "days"}${rest ? ` ${formatSpan(rest)}` : ""}`;
};

export const endOf = (s: Session): Date =>
	new Date(s.start.getTime() + s.minutes * 60_000);

export const formatWithDay = (date: Date): string =>
	`${weekday.format(date)} ${formatTime(date)}`;

const congressDate = (date: Date): string =>
	formatIsoDate(new Date(date.getTime() - DAY_CHANGE_MS));

// A shorter session can run past 06:00 too, but its end is clear from the time alone.
export const endsOnLaterDay = (s: Session): boolean =>
	s.minutes >= HALF_DAY && congressDate(s.start) !== congressDate(endOf(s));

export const formatEnd = (s: Session): string =>
	endsOnLaterDay(s) ? formatWithDay(endOf(s)) : formatTime(endOf(s));

export const minutesBetween = (from: Date, to: Date): number =>
	Math.round((to.getTime() - from.getTime()) / 60_000);

export const minutesUntil = (date: Date, now: Date): number =>
	Math.max(1, minutesBetween(now, date));

export const statusOf = (s: Session, now: Date): Status =>
	endOf(s) <= now ? "over" : s.start <= now ? "live" : "upcoming";

export const progressOf = (s: Session, now: Date): number =>
	Math.min(
		1,
		Math.max(0, (now.getTime() - s.start.getTime()) / (s.minutes * 60_000)),
	);

export const whenLabel = (s: Session, now: Date): string => {
	const status = statusOf(s, now);
	if (status === "over") return `over since ${formatEnd(s)}`;
	if (status === "upcoming") return formatLength(s.minutes);
	const left = minutesUntil(endOf(s), now);
	return left > 60 ? `until ${formatEnd(s)}` : `${formatSpan(left)} left`;
};

export const jumpLabel = (s: Session, now: Date): string => {
	const status = statusOf(s, now);
	if (status === "over") return "Finished";
	return status === "live" ? "Now" : `${formatTime(s.start).slice(0, 2)}:00`;
};
