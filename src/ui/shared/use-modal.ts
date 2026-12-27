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

export function useModal(
	open: boolean,
	onClose: () => void,
): RefObject<HTMLDialogElement | null> {
	const ref = useRef<HTMLDialogElement>(null);
	const latestOnClose = useRef(onClose);
	latestOnClose.current = onClose;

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
		dialog.showModal();
		return () => {
			dialog.removeEventListener("cancel", onCancel);
			dialog.removeEventListener("mousedown", onMouseDown);
			dialog.removeEventListener("mouseup", onMouseUp);
			dialog.removeEventListener("click", onClick);
			dialog.close();
			opener?.focus({ preventScroll: true });
		};
	}, [open]);

	return ref;
}
