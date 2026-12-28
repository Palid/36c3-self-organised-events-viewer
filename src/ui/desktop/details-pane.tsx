import { useLayoutEffect, useRef } from "preact/hooks";
import { colourClass } from "../../core/colours";
import {
	closeSession,
	current,
	view,
	toggleSavedInView,
} from "../../state/store";
import { DetailsBody } from "../shared/details-body";
import { CloseIcon } from "../shared/icons";
import { StarButton } from "../shared/star-button";

// Search and filters can hide the open session's row. The first control of the list stands in for it.
function focusRow(id: string): void {
	const target =
		document.querySelector<HTMLElement>(
			`.desktop-shell__list [data-session="${CSS.escape(id)}"]`,
		) ?? document.querySelector<HTMLElement>(".desktop-shell__list button");
	target?.focus({ preventScroll: true });
	target?.scrollIntoView({ block: "nearest" });
}

// Listens to the clicks and not to the store, which stays the same when a row opens the session that is already open.
document.addEventListener("click", ({ target, detail }) => {
	if (!(target instanceof Element)) return;
	if (!target.closest(".desktop-shell__list [data-session]")) return;
	requestAnimationFrame(() => {
		document
			.querySelector<HTMLElement>(".details-pane .details-body__title")
			?.focus({ focusVisible: detail === 0 });
	});
});

// Keeps the place beside the list, whose width would jump with the first and the last match.
export function EmptyDetailsPane() {
	return (
		<aside class="details-pane is-empty" aria-label="Session details">
			<p class="details-pane__empty">No session to show.</p>
		</aside>
	);
}

export function DetailsPane() {
	const session = current.value;
	const pane = useRef<HTMLElement>(null);
	const shownId = useRef("");
	if (session) shownId.current = session.id;

	useLayoutEffect(() => {
		if (pane.current) pane.current.scrollTop = 0;
	}, [session?.id]);

	useLayoutEffect(() => {
		const element = pane.current;
		return () => {
			if (!element?.contains(document.activeElement)) return;
			requestAnimationFrame(() => {
				if (document.activeElement === document.body) focusRow(shownId.current);
			});
		};
	}, []);

	if (session === null) return null;

	const close = () => {
		closeSession();
		requestAnimationFrame(() => focusRow(session.id));
	};

	return (
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: the key presses come from the controls inside
		<aside
			class={`details-pane plane no-scrollbar ${colourClass(session, view.value === "plan")}`}
			aria-label="Session details"
			ref={pane}
			onKeyDown={({ key }) => {
				if (key !== "Escape") return;
				if (view.value === "list") focusRow(session.id);
				else close();
			}}
		>
			<div class="details-pane__actions">
				<StarButton session={session} withWord onToggle={toggleSavedInView} />
				{view.value !== "list" && (
					<button
						type="button"
						class="details-pane__close hoverable"
						aria-label="Close details"
						onClick={close}
					>
						<CloseIcon />
					</button>
				)}
			</div>
			<DetailsBody session={session} variant="pane" />
		</aside>
	);
}
