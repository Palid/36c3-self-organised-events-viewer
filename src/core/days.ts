import { statusOf } from "./time";
import type { Day, Session } from "./types";

export const sessionsOfDay = (sessions: Session[], day: number): Session[] =>
	sessions.filter((s) => s.day === day);

export const currentDay = (days: Day[], now: Date): number =>
	(days.find((day) => now < day.end) ?? days.at(-1))?.index ?? 1;

export const dayLabels = (
	day: Day,
): { label: string; short: string; long: string } => {
	const date = new Date(day.date);
	const [weekday, , month] = date.toUTCString().split(/,? /);
	const short = `${weekday} ${date.getUTCDate()}`;
	return { label: `Day ${day.index}`, short, long: `${short} ${month}` };
};

export const dayPhase = (
	daySessions: Session[],
	now: Date,
): "empty" | "ahead" | "running" | "over" => {
	if (daySessions.length === 0) return "empty";
	const statuses = daySessions.map((s) => statusOf(s, now));
	if (statuses.every((status) => status === "upcoming")) return "ahead";
	return statuses.every((status) => status === "over") ? "over" : "running";
};

export const nearestDayWithSessions = (
	sessions: Session[],
	days: Day[],
	from: number,
): number | null => {
	const [nearest] = days
		.map((day) => day.index)
		.filter((index) => index !== from && sessions.some((s) => s.day === index))
		.sort((a, b) => Math.abs(a - from) - Math.abs(b - from) || a - b);
	return nearest ?? null;
};
