import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { footerParts } from "../../core/messages";
import { dataStatus, now, shownCount } from "../../state/store";
import { currentEmptyState } from "./empty-state";

const ANNOUNCE_AFTER = 500;

export function ResultStatus() {
	const { count } = footerParts(shownCount.value, null, now.value, false, 0);
	const text =
		dataStatus.value.phase === "ready"
			? (currentEmptyState()?.head ?? count)
			: "";
	const announced = useSignal("");

	useEffect(() => {
		const timer = setTimeout(() => {
			announced.value = text;
		}, ANNOUNCE_AFTER);
		return () => clearTimeout(timer);
	}, [text, announced]);

	return (
		<div class="result-status visually-hidden" role="status">
			{announced.value}
		</div>
	);
}
