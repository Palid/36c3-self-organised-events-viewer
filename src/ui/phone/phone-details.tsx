import { useLayoutEffect, useRef } from "preact/hooks";
import { colourClass } from "../../core/colours";
import { hubLabel } from "../../core/details";
import {
	closeSession,
	current,
	detailsOpen,
	view,
	toggleSavedInView,
} from "../../state/store";
import { DetailsBody } from "../shared/details-body";
import { ArrowIcon, BackIcon } from "../shared/icons";
import { SaveStatus } from "../shared/result-status";
import { StarButton } from "../shared/star-button";
import { useModal } from "../shared/use-modal";

const openButton = (id = "") =>
	document.querySelector<HTMLElement>(`[data-session="${CSS.escape(id)}"]`);

export function PhoneDetails() {
	const session = current.value;
	const id = session?.id;
	const lastId = useRef(id);
	if (id !== undefined) lastId.current = id;
	const ref = useModal(detailsOpen.value, closeSession, () =>
		openButton(lastId.current),
	);

	useLayoutEffect(() => {
		ref.current?.scrollTo(0, 0);
	}, [id, ref]);

	const colours = session
		? ` plane ${colourClass(session, view.value === "plan")}`
		: "";
	return (
		<dialog
			class={`phone-details no-scrollbar${colours}`}
			aria-label="Session details"
			ref={ref}
		>
			{session && (
				<div class="phone-details__screen">
					<div class="phone-details__bar">
						<button
							type="button"
							class="phone-details__back hoverable"
							onClick={closeSession}
						>
							<BackIcon />
							All sessions
						</button>
						<StarButton
							session={session}
							withWord
							onToggle={toggleSavedInView}
						/>
						<SaveStatus />
					</div>
					<div class="phone-details__body">
						<DetailsBody session={session} variant="screen" />
					</div>
					<div class="phone-details__foot">
						<a
							class="button-main"
							href={session.url}
							target="_blank"
							rel="noopener"
							aria-label={hubLabel(session.title)}
						>
							Open on the hub
							<ArrowIcon />
						</a>
					</div>
				</div>
			)}
		</dialog>
	);
}
