import { activeJump, jumpLabels, jumpMode } from "../../core/jump";
import {
	activeSort,
	jumpSpy,
	layout,
	listGroups,
	now,
	planCardGroups,
	tableGroups,
	timeline,
	view,
} from "../../state/store";
import { jumpTo } from "./list-scroll";

export function JumpBar() {
	const onPhone = layout.value === "phone";
	const labels = jumpLabels(jumpMode(view.value, layout.value), {
		listGroups: listGroups.value,
		rowGroups:
			onPhone && view.value === "plan"
				? planCardGroups.value
				: tableGroups.value,
		timeline: timeline.value,
		now: now.value,
		sort: activeSort.value,
	});
	const active = activeJump(labels, jumpSpy.value);
	return (
		<nav aria-label="Jump to a time" class="jump-bar no-scrollbar">
			{labels.map((label) => (
				<button
					key={label}
					type="button"
					class={`jump-bar__button${onPhone ? "" : " hoverable"}`}
					aria-pressed={label === active}
					onClick={() => jumpTo(label)}
				>
					{label}
				</button>
			))}
		</nav>
	);
}
