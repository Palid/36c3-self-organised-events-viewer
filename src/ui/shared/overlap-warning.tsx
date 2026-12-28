import type { Overlap, Part } from "../../core/overlaps";
import { OverlapIcon } from "./icons";

export function OverlapLine({ overlap }: { overlap: Overlap }) {
	return (
		<div class="overlap-line">
			<span class="overlap-line__tag">
				<OverlapIcon />
				{overlap.tag}
			</span>
			<span class="overlap-line__against">{overlap.against}</span>
		</div>
	);
}

export function OverlapStripes({ parts }: { parts: Part[] }) {
	return (
		<>
			{parts.map((part) => (
				<span
					key={part.at}
					class="overlap-stripes"
					aria-hidden="true"
					style={{ top: `${part.at}%`, height: `${part.length}%` }}
				/>
			))}
		</>
	);
}
