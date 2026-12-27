import { SKIPPED_INTRO, SKIPPED_TITLE } from "../../core/messages";
import { closeSkipped, schedule, skippedOpen } from "../../state/store";
import { useModal } from "./use-modal";

export function SkippedDialog() {
	const dialog = useModal(skippedOpen.value, closeSkipped);

	return (
		<dialog
			ref={dialog}
			class="skipped-dialog"
			aria-labelledby="skipped-dialog-title"
		>
			<div class="skipped-dialog__body thin-scrollbar">
				<div class="skipped-dialog__head">
					<h2 class="skipped-dialog__title display" id="skipped-dialog-title">
						{SKIPPED_TITLE}
					</h2>
					<button
						type="button"
						autofocus
						class="skipped-dialog__close button hoverable"
						onClick={closeSkipped}
					>
						Close
					</button>
				</div>
				<p>{SKIPPED_INTRO}</p>
				<ul class="skipped-dialog__list">
					{schedule.value?.skipped.map(({ label, reason }) => (
						<li key={`${label}: ${reason}`} class="skipped-dialog__entry">
							{label}: {reason}
						</li>
					))}
				</ul>
			</div>
		</dialog>
	);
}
