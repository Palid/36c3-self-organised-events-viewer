import { failedState, LOADING_TEXT } from "../../core/messages";
import { retryData } from "../../data/loader";
import { dataStatus } from "../../state/store";

export function LoadingScreen() {
	const { phase, problem } = dataStatus.value;
	const failed = phase === "failed" && problem ? failedState(problem) : null;

	return (
		<div class="loading-screen" role="status">
			{failed ? (
				<>
					<h2 class="loading-screen__head display">{failed.head}</h2>
					<p class="loading-screen__text">{failed.text}</p>
					<button
						type="button"
						class="loading-screen__button"
						onClick={retryData}
					>
						{failed.action}
					</button>
				</>
			) : (
				<p class="loading-screen__text">{LOADING_TEXT}</p>
			)}
		</div>
	);
}
