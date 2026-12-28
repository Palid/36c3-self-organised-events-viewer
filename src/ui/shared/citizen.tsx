import { TYPE_CLASS } from "../../core/colours";
import type { SessionType } from "../../core/types";

interface CitizenProps {
	type: SessionType;
	size: number;
	over?: boolean;
	label?: string;
}

const circle = (x: number, y: number, r: number): string =>
	`M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

// The heavy upper lid of an eye, lower at its outer corner: -1 for an eye whose outer corner is on the left.
const lid = (x: number, y: number, r: number, outer: -1 | 1): string => {
	const round = (value: number): number => Math.round(value * 10) / 10;
	const low = `${round(x + outer * r * 0.99)} ${round(y + r * 0.14)}`;
	const high = `${round(x - outer * r * 0.79)} ${round(y - r * 0.62)}`;
	const [from, to] = outer === -1 ? [low, high] : [high, low];
	return `M${from}A${r} ${r} 0 0 1 ${to}z`;
};

// An empty path keeps the same layers in every face.
const NONE = "M0 0";

interface Face {
	body: string;
	half: string;
	eyes: string;
	pupils: string;
	ink: string;
	antenna: string;
	closedEyes: string;
	// What makes each of them him: the white skullcap, the white hair under it, the heavy lids and the smile.
	cap: string;
	hair: string;
	lids: string;
	smile: string;
}

const FACES: Record<SessionType, Face> = {
	official: {
		body: `M20 8.5L37 20.5 30.6 39H9.4L3 20.5z${circle(33, 4, 3.2)}`,
		half: NONE,
		eyes: circle(14.3, 25.4, 4) + circle(25.7, 25.4, 4),
		pupils: circle(14.3, 25.4, 2.3) + circle(25.7, 25.4, 2.3),
		ink: "M11 32l4.2 3.1 4.8-3.1 4.8 3.1L29 32",
		antenna: "M20 9V4h10",
		closedEyes: "M11 25.6h6.6M22.4 25.6H29",
		cap: "M13.2 13.3L20 8.5l6.8 4.8q-6.8 2.6-13.6 0z",
		hair: "M13.2 13.3L8.1 16.9q3.7.1 6.5-2.9zM26.8 13.3l5.1 3.6q-3.7.1-6.5-2.9z",
		lids: lid(14.3, 25.4, 4, -1) + lid(25.7, 25.4, 4, 1),
		smile: NONE,
	},
	assembly: {
		body: circle(20, 20, 18),
		half: NONE,
		eyes: circle(13.7, 16.2, 6) + circle(26.9, 23.4, 6),
		pupils: circle(13.7, 16.2, 3.4) + circle(26.9, 23.4, 3.4),
		ink: NONE,
		antenna: NONE,
		closedEyes: "M9 16.2h9.4M22.2 23.4h9.4",
		cap: "M6.6 8A18 18 0 0 1 33.4 8Q20 10.6 6.6 8z",
		hair: "M6.6 8A18 18 0 0 0 2.9 14.5Q7 13.4 8.6 8.3zM33.4 8A18 18 0 0 1 37.1 14.5Q33 13.4 31.4 8.3z",
		lids: lid(13.7, 16.2, 6, -1) + lid(26.9, 23.4, 6, 1),
		smile: "M10.5 28.2q4.2 4.4 9 3.2",
	},
	sos: {
		body: "M8 1.5L2 39 38.5 25z",
		half: NONE,
		eyes: circle(10.6, 23, 6) + circle(23.4, 20.6, 6),
		pupils: circle(10.6, 23, 3.4) + circle(23.4, 20.6, 3.4),
		ink: NONE,
		antenna: NONE,
		closedEyes: "M6 23h9.4M18.8 21h9.4",
		cap: "M6.8 9L8 1.5l6.1 4.7Q10.8 9.4 6.8 9z",
		hair: "M6.8 9L6 14q2.6-1.5 2.8-4.7zM14.1 6.2l4.8 3.7q-3.3.3-5.9-2.3z",
		lids: lid(10.6, 23, 6, -1) + lid(23.4, 20.6, 6, 1),
		smile: "M9.6 31.6q4.6 1.6 8.2-1.6",
	},
	other: {
		body: "M20 1.5L39 20 20 38.5 1 20z",
		half: "M20 1.5V38.5L1 20z",
		eyes: NONE,
		pupils: NONE,
		ink: "M8.5 20h7.5M26.5 15.8c-2 0-3 1.9-3 4.2s1 4.2 3 4.2 3-1.9 3-4.2-1-4.2-3-4.2z",
		antenna: NONE,
		closedEyes: "M8.5 20h7.5M23.5 20H31",
		cap: "M14.3 7.05L20 1.5l5.7 5.55q-5.7 2.5-11.4 0z",
		hair: "M14.3 7.05L10.3 10.95q3.5-.05 5.3-3.05zM25.7 7.05l4 3.9q-3.5-.05-5.3-3.05z",
		lids: NONE,
		smile: "M13.6 27.2q6.4 4.4 12.8 0",
	},
};

// The two-tone diamond has no eyes to close: its closed face replaces the ink.
const closedInk = (type: SessionType, face: Face): string =>
	type === "other" ? face.closedEyes : face.ink + face.closedEyes;

export function Citizen({ type, size, over = false, label }: CitizenProps) {
	const face = FACES[type];
	return (
		<svg
			class={`citizen ${TYPE_CLASS[type]}`}
			width={size}
			height={size}
			viewBox="-1 -1 42 42"
			stroke-linejoin="round"
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : "true"}
		>
			<path
				class="citizen__antenna"
				d={face.antenna}
				fill="none"
				stroke-width="2.6"
			/>
			<path class="citizen__body" d={face.body} stroke-width="1.8" />
			<path class="citizen__half" d={face.half} />
			<path
				d={face.hair + face.cap}
				fill="#F8FBF4"
				stroke="#031202"
				stroke-width="1.2"
			/>
			<path
				d={over ? NONE : face.eyes}
				fill="#F8FBF4"
				stroke="#031202"
				stroke-width="1.2"
			/>
			<path d={over ? NONE : face.pupils} fill="#031202" />
			<path
				class="citizen__lid"
				d={over ? NONE : face.lids}
				stroke="#031202"
				stroke-width="1.2"
			/>
			<path
				d={face.smile}
				fill="none"
				stroke="#031202"
				stroke-width="1.8"
				stroke-linecap="round"
			/>
			<path
				d={over ? closedInk(type, face) : face.ink}
				fill="none"
				stroke="#031202"
				stroke-width="2.4"
				stroke-linejoin="miter"
			/>
		</svg>
	);
}
