import { colourClass } from "./colours";
import { timeRange } from "./details";
import {
	endsOnLaterDay,
	formatSpan,
	formatTime,
	statusOf,
	whenLabel,
} from "./time";
import type { Block } from "./timeline";

export const ROOM_WIDTH = 137;
export const GUTTER = 87;

export interface BlockView {
	className: string;
	style: { top: string; height: string; left: string; width: string };
	lines: number;
	showSpeakers: boolean;
	showTrack: boolean;
	overlapInHead: boolean;
	head: string;
}

// The start and the end of a session cut off at an edge of the grid take up to four lines in a narrow lane.
const LONG_HEAD = 60;
// The lowest block with room for the head, a line of the title and the overlap below them.
const LOW_WITH_OVERLAP = 75;

export const planWidth = (rooms: number): number => GUTTER + rooms * ROOM_WIDTH;

export const blockView = (
	block: Block,
	now: Date,
	state: { dimmed: boolean; selected: boolean; overlapping: boolean },
	shownDay = block.session.day,
): BlockView => {
	const { session: s, height, lane, lanes } = block;
	const status = statusOf(s, now);
	const showSpeakers = height >= 110;
	const showTrack = !state.overlapping && height >= 140;
	const overlapInHead = state.overlapping && height < LOW_WITH_OVERLAP;
	const isCut = s.day !== shownDay || endsOnLaterDay(s);
	const room =
		height -
		38 -
		(showSpeakers ? 20 : 0) -
		(showTrack || state.overlapping ? 18 : 0) -
		(isCut ? LONG_HEAD : 0);
	const classes = ["plan-block", colourClass(s, true)];
	if (state.dimmed) classes.push("is-dim");
	else if (status === "over") classes.push("is-past");
	if (state.selected) classes.push("is-selected");
	if (isCut) classes.push("is-cut");
	const { from, to } = timeRange(s, shownDay);
	if (state.overlapping) classes.push("is-overlapping");
	const length = status === "live" ? whenLabel(s, now) : formatSpan(s.minutes);

	return {
		className: classes.join(" "),
		style: {
			top: `${block.top + 2}px`,
			height: `${height}px`,
			left: `${(100 / lanes) * lane}%`,
			width: `${100 / lanes}%`,
		},
		lines: Math.max(1, Math.min(6, Math.floor(room / 19))),
		showSpeakers,
		showTrack,
		overlapInHead,
		head: isCut ? `${from} to ${to}` : `${formatTime(s.start)}, ${length}`,
	};
};
