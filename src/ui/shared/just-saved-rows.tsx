import { Fragment } from "preact";
import { TYPE_CLASS } from "../../core/colours";
import { type Overlap, overlapAxis, overlapParts } from "../../core/overlaps";
import type { Session } from "../../core/types";
import { OverlapBar } from "./overlap-bar";

export function JustSavedRows({
	session,
	overlap,
}: {
	session: Session;
	overlap: Overlap;
}) {
	const axis = overlapAxis([session, ...overlap.others]);
	const others = overlap.others.toSorted(
		(a, b) => a.start.getTime() - b.start.getTime(),
	);
	return (
		<div class={`just-saved__rows ${TYPE_CLASS[session.type]}`}>
			<div class="just-saved__hours" aria-hidden="true">
				{axis.ticks.map((tick) => (
					<span key={tick.at} style={{ left: `${tick.at}%` }}>
						{tick.label}
					</span>
				))}
			</div>
			<div class="just-saved__name is-own">This session</div>
			<OverlapBar axis={axis} session={session} parts={overlap.parts} />
			{others.map((other) => (
				<Fragment key={other.id}>
					<div class="just-saved__name">{other.title}</div>
					<OverlapBar
						axis={axis}
						session={other}
						parts={overlapParts(other, [session]).parts}
						pale
					/>
				</Fragment>
			))}
		</div>
	);
}
