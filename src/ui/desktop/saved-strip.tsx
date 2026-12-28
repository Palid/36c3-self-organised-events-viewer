import type { TargetedMouseEvent } from "preact";
import { justSavedHeading, MANY, type Overlap } from "../../core/overlaps";
import type { Session } from "../../core/types";
import { compareSaved, dismissJustSaved, toggleSaved } from "../../state/store";
import { OverlapIcon } from "../shared/icons";
import { JustSavedRows } from "../shared/just-saved-rows";

// The strip goes away with the pressed button, so focus moves to the star of its row first.
function focusStar({ currentTarget }: TargetedMouseEvent<HTMLButtonElement>) {
	currentTarget
		.closest("article")
		?.querySelector<HTMLElement>(".star-button")
		?.focus();
}

export function SavedStrip({
	session,
	overlap,
}: {
	session: Session;
	overlap: Overlap;
}) {
	const count = overlap.others.length;
	const short = count >= MANY;
	return (
		<div class={`just-saved-strip overlap-block${short ? " is-short" : ""}`}>
			<h4 class="just-saved-strip__heading">
				<OverlapIcon />
				<span role="status">{justSavedHeading(count)}</span>
			</h4>
			{!short && <JustSavedRows session={session} overlap={overlap} />}
			<div class="just-saved-strip__buttons">
				{short && (
					<button
						type="button"
						class="hoverable"
						onClick={() => compareSaved(session.id)}
					>
						Compare all {count + 1}
					</button>
				)}
				<button
					type="button"
					class="hoverable"
					onClick={(event) => {
						focusStar(event);
						dismissJustSaved();
					}}
				>
					Keep all
				</button>
				<button
					type="button"
					class="hoverable"
					onClick={(event) => {
						focusStar(event);
						toggleSaved(session.id);
					}}
				>
					Don’t save this one
				</button>
			</div>
		</div>
	);
}
