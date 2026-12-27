import type { TargetedMouseEvent } from "preact";
import { LOADING_TEXT, partialNotice, staleNotice } from "../../core/messages";
import { dataStatus, now, openSkipped, schedule } from "../../state/store";
import { moveFocusOn } from "./empty-state";
import { useRetry } from "./loading-screen";

export function DataNotice() {
	const { problem, dataAt } = dataStatus.value;
	const skipped = schedule.value?.skipped.length ?? 0;
	const stale =
		problem && dataAt ? staleNotice(problem, dataAt, now.value) : null;
	const partial = skipped > 0 ? partialNotice(skipped) : null;
	const { working, retry } = useRetry(problem);
	const tryAgain = async ({
		currentTarget: button,
	}: TargetedMouseEvent<HTMLButtonElement>) => {
		const list = document.querySelector<HTMLElement>(
			".desktop-shell__list, .phone-shell__list",
		) as HTMLElement;
		// Someone who tapped or clicked keeps their place in the list.
		const preventScroll = !button.matches(":focus-visible");
		await retry();
		moveFocusOn(button, list, () => list.querySelector(".cover"), {
			preventScroll,
		});
	};

	// The live region stays in the page while empty, so a notice that appears later is announced.
	return (
		<div class="data-notice" role="status">
			{stale && (
				<p key="stale" class="data-notice__line">
					<span>{stale.text}</span>
					<button
						type="button"
						class="data-notice__button hoverable"
						aria-disabled={working}
						onClick={tryAgain}
					>
						{working ? LOADING_TEXT : stale.action}
					</button>
				</p>
			)}
			{partial && (
				<p key="partial" class="data-notice__line">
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
