import { footerParts } from "../../core/messages";
import { matchesCongressTime } from "../../core/time";
import {
	dataStatus,
	now,
	openSkipped,
	schedule,
	sessions,
} from "../../state/store";

export function DataFooter() {
	if (schedule.value === null) return null;
	const { dataAt, problem } = dataStatus.value;
	const { count, time, skipped } = footerParts(
		sessions.value.length,
		dataAt,
		now.value,
		problem !== null,
		schedule.value.skipped.length,
	);

	return (
		<>
			<p class="data-footer">
				{[count, time].filter(Boolean).join(" · ")}
				{skipped && (
					<>
						{" · "}
						<button
							type="button"
							class="data-footer__button hoverable"
							onClick={openSkipped}
						>
							{skipped}
						</button>
					</>
				)}
			</p>
			{!matchesCongressTime(now.value, now.value.getTimezoneOffset()) && (
				<p class="data-footer">All times are Hamburg time.</p>
			)}
		</>
	);
}
