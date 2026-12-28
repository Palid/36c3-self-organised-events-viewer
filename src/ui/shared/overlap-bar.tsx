import type { Axis, Part } from "../../core/overlaps";
import type { Session } from "../../core/types";

interface OverlapBarProps {
	axis: Axis;
	session: Session;
	parts: Part[];
	pale?: boolean;
}

export function OverlapBar({ axis, session, parts, pale }: OverlapBarProps) {
	const { at, length } = axis.bar(session);
	return (
		<div class="overlap-bar" aria-hidden="true">
			{axis.ticks.map((tick) => (
				<span
					key={tick.at}
					class="overlap-bar__tick"
					style={{ left: `${tick.at}%` }}
				/>
			))}
			<div class="overlap-bar__row">
				<div
					class={`overlap-bar__bar${pale ? " is-pale" : ""}`}
					style={{ left: `${at}%`, width: `${length}%` }}
				>
					{parts.map((part) => (
						<span
							key={part.at}
							class="overlap-stripes"
							style={{ left: `${part.at}%`, width: `${part.length}%` }}
						/>
					))}
				</div>
			</div>
		</div>
	);
}
