import { partialNotice, staleNotice } from "../../core/messages";
import { retryData } from "../../data/loader";
import { dataStatus, now, openSkipped, schedule } from "../../state/store";

export function DataNotice() {
	const { problem, dataAt } = dataStatus.value;
	const skipped = schedule.value?.skipped.length ?? 0;
	const stale =
		problem && dataAt ? staleNotice(problem, dataAt, now.value) : null;
	const partial = skipped > 0 ? partialNotice(skipped) : null;

	// The live region stays in the page while empty, so a notice that appears later is announced.
	return (
		<div class="data-notice" role="status">
			{stale && (
				<p class="data-notice__line">
					<span>{stale.text}</span>
					<button
						type="button"
						class="data-notice__button hoverable"
						onClick={retryData}
					>
						{stale.action}
					</button>
				</p>
			)}
			{partial && (
				<p class="data-notice__line">
					<span>{partial.text}</span>
					<button
						type="button"
						class="data-notice__button hoverable"
						onClick={openSkipped}
					>
						{partial.action}
					</button>
				</p>
			)}
		</div>
	);
}
