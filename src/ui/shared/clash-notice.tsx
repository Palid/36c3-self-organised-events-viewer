import { clashNotice } from "../../core/overlaps";
import { dataStatus, shownClashes } from "../../state/store";
import { OverlapIcon } from "./icons";

export function ClashNotice() {
	const count = shownClashes.value;
	if (dataStatus.value.phase !== "ready" || count === 0) return null;
	return (
		<p class="data-notice__line clash-notice">
			<span>
				<OverlapIcon />
				{clashNotice(count)}
			</span>
		</p>
	);
}
