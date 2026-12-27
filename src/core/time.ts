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

export const formatTime = (date: Date): string => clock.format(date);

export const formatIsoDate = (date: Date): string => isoDate.format(date);

export const formatSpan = (minutes: number): string => {
	if (minutes < 60) return `${minutes} min`;
	const rest = minutes % 60;
	return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
};

export const endOf = (s: Session): Date =>
	new Date(s.start.getTime() + s.minutes * 60_000);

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
	if (status === "over") return `over since ${formatTime(endOf(s))}`;
	if (status === "upcoming") return formatSpan(s.minutes);
	const left = minutesUntil(endOf(s), now);
	return left > 60
		? `until ${formatTime(endOf(s))}`
		: `${formatSpan(left)} left`;
};

export const jumpLabel = (s: Session, now: Date): string => {
	const status = statusOf(s, now);
	if (status === "over") return "Finished";
	return status === "live" ? "Now" : `${formatTime(s.start).slice(0, 2)}:00`;
};
