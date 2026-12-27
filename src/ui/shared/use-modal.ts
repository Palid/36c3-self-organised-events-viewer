import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

let clicked: HTMLElement | null = null;

// WebKit does not focus a button on a tap or a click, so the dialog cannot learn from the focus what opened it. A key press clicks too.
document.addEventListener(
	"click",
	({ target }) => {
		clicked = (target as Element).closest("button");
		// The dialog opens before the next task. A later one, such as Forward, was not opened by this click.
		setTimeout(() => {
			clicked = null;
		});
	},
	true,
);

export const clickedButton = (): HTMLElement | null => clicked;

function focusList(): void {
	const list = document.querySelector("main");
	if (list === null) return;
	list.tabIndex = -1;
	list.focus({ preventScroll: true });
	// Left in place, the attribute would let every click in the list focus it.
	list.addEventListener("blur", () => list.removeAttribute("tabindex"), {
		once: true,
	});
}

export function returnFocus(
	opener: HTMLElement | null,
	findOpener?: () => HTMLElement | null,
): void {
	if (opener?.isConnected) {
		opener.focus({ preventScroll: true });
		return;
	}
	const control = findOpener?.();
	if (!control) {
		focusList();
		return;
	}
	control.focus();
	// WebKit does not always scroll to a control that gets the focus while a dialog closes.
	control.scrollIntoView({ block: "nearest" });
}

export function useModal(
	open: boolean,
	onClose: () => void,
	findOpener?: () => HTMLElement | null,
): RefObject<HTMLDialogElement | null> {
	const ref = useRef<HTMLDialogElement>(null);
	const latestOnClose = useRef(onClose);
	latestOnClose.current = onClose;
	const latestFindOpener = useRef(findOpener);
	latestFindOpener.current = findOpener;

	useLayoutEffect(() => {
		const dialog = ref.current;
		if (!open || dialog === null) return;
		const opener = clicked;
		const onCancel = (event: Event) => {
			event.preventDefault();
			latestOnClose.current();
		};
		let pressed: EventTarget | null = null;
		let released: EventTarget | null = null;
		const onMouseDown = (event: MouseEvent) => {
			pressed = event.target;
		};
		const onMouseUp = (event: MouseEvent) => {
			released = event.target;
		};
		// A click that starts or ends inside the dialog also has the dialog as its target.
		const onClick = ({ target }: MouseEvent) => {
			if (target === dialog && pressed === dialog && released === dialog) {
				latestOnClose.current();
			}
		};
		dialog.addEventListener("cancel", onCancel);
		dialog.addEventListener("mousedown", onMouseDown);
		dialog.addEventListener("mouseup", onMouseUp);
		dialog.addEventListener("click", onClick);
		// WebKit lets the focus move from a modal dialog into another one below it.
		const below = document.querySelectorAll<HTMLDialogElement>(
			"dialog[open]:not([inert])",
		);
		dialog.showModal();
		for (const layer of below) layer.inert = true;
		return () => {
			dialog.removeEventListener("cancel", onCancel);
			dialog.removeEventListener("mousedown", onMouseDown);
			dialog.removeEventListener("mouseup", onMouseUp);
			dialog.removeEventListener("click", onClick);
			for (const layer of below) layer.inert = false;
			dialog.close();
			returnFocus(opener, latestFindOpener.current);
		};
	}, [open]);

	return ref;
}
