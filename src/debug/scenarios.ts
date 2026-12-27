import { batch } from "@preact/signals";
import { DEFAULT_FILTERS } from "../core/query";
import type {
	DataProblem,
	DataStatus,
	Payload,
	Session,
	SkippedEntry,
	View,
} from "../core/types";
import { reviveSchedule } from "../core/wire";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import { dataStatus, day, filters, now, schedule, view } from "../state/store";

export interface Scenario {
	name: string;
	title: string;
	when: string;
	look: string;
	now?: string;
	view?: View;
	day?: number;
	phase?: DataStatus["phase"];
	problem?: DataProblem;
	dataAt?: string;
	skipped?: SkippedEntry[];
	extra?: Session[];
}

const berlin = (time: string): Date => new Date(`${time}+01:00`);

const madeUp = (
	title: string,
	room: string,
	time: string,
	minutes: number,
	trackSlug: string,
): Session => ({
	id: `made-up ${room} ${time}`,
	title,
	start: berlin(time),
	minutes,
	day: 1,
	room,
	type: "official",
	languages: ["en"],
	speakers: ["Example Speaker"],
	track: sample.tracks.find((track) => track.slug === trackSlug)?.name ?? "",
	trackSlug,
	recorded: true,
	interpretations: [],
	format: "Talk",
	url: "https://example.org/",
});

export const SCENARIOS: Scenario[] = [
	{
		name: "loading",
		title: "Loading",
		when: "A first visit, before the schedule has arrived. On a good connection this lasts a moment.",
		look: "“Loading sessions” where the list will be.",
		phase: "loading",
	},
	{
		name: "failed",
		title: "First load failed",
		when: "A first visit where the schedule server does not answer. The device has no stored copy, so there is nothing to show.",
		look: "“Sessions could not be loaded”, the reason and a “Try again” button.",
		phase: "failed",
		problem: "failed",
	},
	{
		name: "offline",
		title: "Offline, showing a stored copy",
		when: "A visitor comes back without a connection. The app shows the schedule it stored at 11:40.",
		look: "A notice above the sessions: you are offline, the data is from 11:40, and a “Try again” button.",
		problem: "offline",
		dataAt: "2026-12-27T11:40:00",
	},
	{
		name: "challenged",
		title: "Page has to be reloaded",
		when: "The hosting firewall wants the page loaded again before it sends new data. The app keeps showing what it has.",
		look: "A notice above the sessions: the schedule could not be refreshed, the data is from 11:40, and a “Reload” button.",
		problem: "challenged",
		dataAt: "2026-12-27T11:40:00",
	},
	{
		name: "partial",
		title: "Some sessions are missing",
		when: "The schedule holds entries the app cannot read, for example one without a title. All other sessions show as usual.",
		look: "A notice that 3 sessions are missing. “Show which” lists them.",
		skipped: [
			{ label: "Entry 17", reason: "no title" },
			{ label: "Made-up workshop", reason: "no start or end time" },
			{ label: "Made-up lightning talks", reason: "ends before it starts" },
		],
	},
	{
		name: "day-over",
		title: "The day is over",
		when: "Early on the second morning, at 05:30. Every session of Day 1 has finished, and the next day starts at 06:00.",
		look: "“Day 1 is over” and a button that shows the finished sessions.",
		now: "2026-12-28T05:30:00",
	},
	{
		name: "not-started",
		title: "The day has not started",
		when: "08:00 on Day 1, before the first session at 11:00.",
		look: "Nothing is on now. The list starts with the first sessions of the day.",
		now: "2026-12-27T08:00:00",
	},
	{
		name: "midnight",
		title: "Sessions past midnight",
		when: "Late evening, when the main halls run past midnight. These sessions still belong to Day 1, because a day ends at 06:00. The late sessions are made up.",
		look: "The Fahrplan view. On a wide screen, scroll down to 22:30: the grid carries on past 00:00 until 02:00. On a phone, the cards for 00:00 and 01:00 follow those of the evening.",
		now: "2026-12-27T22:45:00",
		view: "plan",
		extra: [
			madeUp(
				"Made-up late talk",
				"access",
				"2026-12-27T22:30:00",
				60,
				"security-hacking",
			),
			madeUp(
				"Made-up talk across midnight",
				"distribute",
				"2026-12-27T23:30:00",
				60,
				"science",
			),
			madeUp(
				"Made-up night show",
				"fork",
				"2026-12-28T00:00:00",
				90,
				"entertainment",
			),
			madeUp(
				"Made-up last talk of the night",
				"access",
				"2026-12-28T01:00:00",
				60,
				"hardware",
			),
		],
	},
	{
		name: "parallel",
		title: "Sessions at the same time in one hall",
		when: "The schedule puts overlapping sessions into one hall, by mistake or after a late change. The extra sessions are made up.",
		look: "The Fahrplan view. On a wide screen, the sessions in the hall “access” around 12:00 stand side by side and none covers another. On a phone they follow one another.",
		view: "plan",
		extra: [
			madeUp(
				"Made-up overlapping talk",
				"access",
				"2026-12-27T11:50:00",
				60,
				"science",
			),
			madeUp(
				"Made-up second overlapping talk",
				"access",
				"2026-12-27T12:00:00",
				45,
				"art-culture-beauty",
			),
		],
	},
	{
		name: "empty-day",
		title: "A day without sessions",
		when: "The schedule has no sessions yet for one of the days, here Day 4.",
		look: "A message that Day 4 has no sessions, and a button that goes to a day that has some.",
		now: "2026-12-30T12:05:00",
		day: 4,
	},
];

export function applyScenario({
	now: time = "2026-12-27T12:05:00",
	view: shownView = "list",
	day: shownDay = 1,
	phase = "ready",
	problem,
	dataAt,
	skipped = [],
	extra = [],
}: Scenario): void {
	const base = reviveSchedule(sample as Payload);
	batch(() => {
		now.value = berlin(time);
		view.value = shownView;
		day.value = shownDay;
		// A choice remembered from an earlier click, such as "Show finished", would hide the state.
		filters.value = DEFAULT_FILTERS;
		schedule.value =
			phase === "ready"
				? {
						...base,
						skipped,
						sessions: [...base.sessions, ...extra].sort(
							(a, b) => a.start.getTime() - b.start.getTime(),
						),
					}
				: null;
		dataStatus.value = {
			phase,
			problem: problem ?? null,
			dataAt: phase === "ready" ? berlin(dataAt ?? time) : null,
		};
	});
}
