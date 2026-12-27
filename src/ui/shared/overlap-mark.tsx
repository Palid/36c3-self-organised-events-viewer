import { OVERLAPS, withSaved } from "../../core/overlaps";
import type { Session } from "../../core/types";
import { saved, savedOverlaps } from "../../state/store";
import { OverlapIcon } from "./icons";

interface OverlapMarkProps {
	session: Session;
	id?: string;
}

export function OverlapMark({ session, id }: OverlapMarkProps) {
	const count = savedOverlaps.value.get(session.id);
	if (!count) return null;
	const clashes = saved.value.has(session.id);
	return (
		<span class={`overlap-mark${clashes ? " is-clash" : ""}`} id={id}>
			<OverlapIcon />
			<span class="overlap-mark__words">
				{OVERLAPS}
				<span class="overlap-mark__rest"> {withSaved(count)}</span>
			</span>
		</span>
	);
}
