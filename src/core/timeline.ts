import { knownFirst, MAIN_HALLS } from "./fields";
import { endOf, endsOnLaterDay, formatTime, minutesBetween } from "./time";
import type { Session } from "./types";

export interface Block {
	session: Session;
	top: number;
	height: number;
	lane: number;
	lanes: number;
}

interface TimelineRoom {
	room: string;
	blocks: Block[];
}

export interface Timeline {
	rooms: TimelineRoom[];
	marks: { label: string; top: number; full: boolean }[];
	height: number;
	from: Date;
	pxPerMinute: number;
}

const PX_PER_MINUTE = 4;
const BLOCK_GAP = 4;
const HOUR = 3_600_000;

export const timelineRooms = (chosen: string[]): string[] =>
	chosen.length ? knownFirst(chosen, MAIN_HALLS) : MAIN_HALLS;

const layoutRoom = (
	room: string,
	sessions: Session[],
	y: (date: Date) => number,
	height: number,
): TimelineRoom => {
	const blocks: Block[] = [];
	let cluster: Block[] = [];
	let laneEnds: number[] = [];
	const close = () => {
		for (const block of cluster) block.lanes = laneEnds.length;
		cluster = [];
		laneEnds = [];
	};
	for (const s of sessions.toSorted(
		(a, b) => a.start.getTime() - b.start.getTime(),
	)) {
		const start = s.start.getTime();
		if (laneEnds.length && Math.max(...laneEnds) <= start) close();
		let lane = laneEnds.findIndex((end) => end <= start);
		if (lane < 0) lane = laneEnds.length;
		laneEnds[lane] = endOf(s).getTime();
		const block = {
			session: s,
			top: y(s.start),
			height: Math.max(
				Math.min(y(endOf(s)), height) - y(s.start) - BLOCK_GAP,
				24,
			),
			lane,
			lanes: 1,
		};
		cluster.push(block);
		blocks.push(block);
	}
	close();
	return { room, blocks };
};

// A session that ends on a later day is cut off at the end of the grid instead of making it longer.
const lastHourOf = (s: Session): number =>
	endsOnLaterDay(s) ? s.start.getTime() + HOUR : endOf(s).getTime();

// Pass every session of the day: the ones the filters exclude are drawn as outlines, not removed.
export const layoutTimeline = (
	daySessions: Session[],
	rooms: string[],
	pxPerMinute = PX_PER_MINUTE,
): Timeline => {
	const inRooms = daySessions.filter((s) => rooms.includes(s.room));
	if (!inRooms.length) {
		return {
			rooms: rooms.map((room) => ({ room, blocks: [] })),
			marks: [],
			height: 0,
			from: new Date(0),
			pxPerMinute,
		};
	}
	const from = new Date(
		Math.floor(Math.min(...inRooms.map((s) => s.start.getTime())) / HOUR) *
			HOUR,
	);
	const to = new Date(
		Math.ceil(Math.max(...inRooms.map(lastHourOf)) / HOUR) * HOUR,
	);
	const y = (date: Date) => minutesBetween(from, date) * pxPerMinute;
	const marks: Timeline["marks"] = [];
	for (let t = from.getTime(); t < to.getTime(); t += HOUR / 2) {
		const date = new Date(t);
		marks.push({ label: formatTime(date), top: y(date), full: t % HOUR === 0 });
	}
	return {
		rooms: rooms.map((room) =>
			layoutRoom(
				room,
				inRooms.filter((s) => s.room === room),
				y,
				y(to),
			),
		),
		marks,
		height: y(to),
		from,
		pxPerMinute,
	};
};

export const nowOffset = (timeline: Timeline, now: Date): number =>
	minutesBetween(timeline.from, now) * timeline.pxPerMinute;
