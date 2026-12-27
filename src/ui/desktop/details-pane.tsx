import { useLayoutEffect, useRef } from "preact/hooks";
import { colourClass } from "../../core/colours";
import { closeSession, current, view } from "../../state/store";
import { DetailsBody } from "../shared/details-body";
import { CloseIcon } from "../shared/icons";
import { StarButton } from "../shared/star-button";

export function DetailsPane() {
	const session = current.value;
	const pane = useRef<HTMLElement>(null);
	const opener = useRef<HTMLElement | null>(null);

	useLayoutEffect(() => {
		const element = pane.current;
		if (element === null) return;
		element.scrollTop = 0;
		const active = document.activeElement;
		if (active instanceof HTMLElement && !element.contains(active)) {
			opener.current = active;
		}
	}, [session?.id]);

	useLayoutEffect(() => {
		const element = pane.current;
		return () => {
			if (element?.contains(document.activeElement)) {
				opener.current?.focus({ preventScroll: true });
			}
		};
	}, []);

	if (session === null) return null;
	return (
		<aside
			class={`details-pane plane no-scrollbar ${colourClass(session, view.value === "plan")}`}
			aria-label="Session details"
			ref={pane}
		>
			<div class="details-pane__actions">
				<StarButton session={session} withWord />
				{view.value !== "list" && (
					<button
						type="button"
						class="details-pane__close hoverable"
						aria-label="Close details"
						onClick={closeSession}
					>
						<CloseIcon />
					</button>
				)}
			</div>
			<DetailsBody session={session} variant="pane" />
		</aside>
	);
}
