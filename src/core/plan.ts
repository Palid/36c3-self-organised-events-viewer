import { colourClass } from "./colours";
import { formatSpan, formatTime, statusOf, whenLabel } from "./time";
import type { Block } from "./timeline";

export const ROOM_WIDTH = 137;
export const GUTTER = 87;

export interface BlockView {
	className: string;
	style: { top: string; height: string; left: string; width: string };
	lines: number;
	showSpeakers: boolean;
	showTrack: boolean;
	head: string;
}

export const planWidth = (rooms: number): number => GUTTER + rooms * ROOM_WIDTH;

export const blockView = (
	block: Block,
	now: Date,
	state: { dimmed: boolean; selected: boolean },
): BlockView => {
	const { session: s, height, lane, lanes } = block;
	const status = statusOf(s, now);
	const showSpeakers = height >= 110;
	const showTrack = height >= 140;
	const room = height - 38 - (showSpeakers ? 20 : 0) - (showTrack ? 18 : 0);
	const classes = ["plan-block", colourClass(s, true)];
	if (state.dimmed) classes.push("is-dim");
	else if (status === "over") classes.push("is-past");
	if (state.selected) classes.push("is-selected");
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
		head: `${formatTime(s.start)}, ${length}`,
	};
};
