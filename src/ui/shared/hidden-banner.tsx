import { hiddenNotice } from "../../core/messages";
import { layout, query, showAllFilters, view } from "../../state/store";
import { revealSessions } from "./empty-state";

export function HiddenBanner() {
	const { visible, hiddenByFilters } = query.value;
	const grid = layout.value === "desktop" && view.value === "plan";
	if (grid || hiddenByFilters === 0 || visible.length === 0) return null;

	return (
		<div class="hidden-banner">
			<span>{hiddenNotice(hiddenByFilters)}</span>
			<button
				type="button"
				class="hidden-banner__button hoverable"
				onClick={({ currentTarget }) =>
					revealSessions(currentTarget, showAllFilters)
				}
			>
				Show them
			</button>
		</div>
	);
}
