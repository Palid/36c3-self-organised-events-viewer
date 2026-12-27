import { useSignal } from "@preact/signals";
import { failedState, LOADING_TEXT } from "../../core/messages";
import type { DataProblem } from "../../core/types";
import { refreshData, retryData } from "../../data/loader";
import { dataStatus } from "../../state/store";
import { revealSessions } from "./empty-state";

export function useRetry(problem: DataProblem | null) {
	const working = useSignal(false);
	const retry = async () => {
		if (working.value) return;
		if (problem === "challenged") return retryData();
		working.value = true;
		await refreshData();
		working.value = false;
	};
	return { working: working.value, retry };
}

export function LoadingScreen() {
	const { phase, problem } = dataStatus.value;
	const failed = phase === "failed" && problem ? failedState(problem) : null;
	const { working, retry } = useRetry(problem);

	return (
		<div class="loading-screen" role="status">
			{failed ? (
				<>
					<h2 class="loading-screen__head display">{failed.head}</h2>
					<p class="loading-screen__text">{failed.text}</p>
					<button
						type="button"
						class="loading-screen__button"
						aria-disabled={working}
						onClick={({ currentTarget }) =>
							revealSessions(currentTarget, retry)
						}
					>
						{working ? LOADING_TEXT : failed.action}
					</button>
				</>
			) : (
				<p class="loading-screen__text">{LOADING_TEXT}</p>
			)}
		</div>
	);
}
