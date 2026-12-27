import type { Payload, Schedule } from "./types";

export const isPayload = (value: unknown): value is Payload => {
	if (typeof value !== "object" || value === null) return false;
	const { version, days, tracks, skipped, sessions } = value as Partial<
		Record<keyof Payload, unknown>
	>;
	return (
		version === 1 &&
		Array.isArray(days) &&
		Array.isArray(tracks) &&
		Array.isArray(skipped) &&
		Array.isArray(sessions) &&
		sessions.length > 0
	);
};

export const reviveSchedule = (payload: Payload): Schedule => ({
	days: payload.days.map((day) => ({
		...day,
		start: new Date(day.start),
		end: new Date(day.end),
	})),
	tracks: payload.tracks,
	skipped: payload.skipped,
	sessions: payload.sessions.map((s) => ({ ...s, start: new Date(s.start) })),
});
