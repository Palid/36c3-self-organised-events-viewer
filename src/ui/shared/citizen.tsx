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
}

const FACES: Record<SessionType, Face> = {
	official: {
		body: `M20 8.5L37 20.5 30.6 39H9.4L3 20.5z${circle(33, 4, 3.2)}`,
		half: NONE,
		eyes: circle(14.3, 25.4, 4) + circle(25.7, 25.4, 4),
		pupils: circle(14.3, 25.4, 2.3) + circle(25.7, 25.4, 2.3),
		ink: "M13.6 18.4l6.4 3.8 6.4-3.8M11 32l4.2 3.1 4.8-3.1 4.8 3.1L29 32",
		antenna: "M20 9V4h10",
		closedEyes: "M11 25.6h6.6M22.4 25.6H29",
	},
	assembly: {
		body: circle(20, 20, 18),
		half: NONE,
		eyes: circle(13.7, 16.2, 6) + circle(26.9, 23.4, 6),
		pupils: circle(13.7, 16.2, 3.4) + circle(26.9, 23.4, 3.4),
		ink: NONE,
		antenna: NONE,
		closedEyes: "M9 16.2h9.4M22.2 23.4h9.4",
	},
	sos: {
		body: "M8 1.5L2 39 38.5 25z",
		half: NONE,
		eyes: circle(10.6, 23, 6) + circle(23.4, 20.6, 6),
		pupils: circle(10.6, 23, 3.4) + circle(23.4, 20.6, 3.4),
		ink: NONE,
		antenna: NONE,
		closedEyes: "M6 23h9.4M18.8 21h9.4",
	},
	other: {
		body: "M20 1.5L39 20 20 38.5 1 20z",
		half: "M20 1.5V38.5L1 20z",
		eyes: NONE,
		pupils: NONE,
		ink: "M8.5 20h7.5M26.5 15.8c-2 0-3 1.9-3 4.2s1 4.2 3 4.2 3-1.9 3-4.2-1-4.2-3-4.2z",
		antenna: NONE,
		closedEyes: "M8.5 20h7.5M23.5 20H31",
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
				d={over ? NONE : face.eyes}
				fill="#F8FBF4"
				stroke="#031202"
				stroke-width="1.2"
			/>
			<path d={over ? NONE : face.pupils} fill="#031202" />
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
