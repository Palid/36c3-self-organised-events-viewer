import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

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
		};
	}, [open]);

	return ref;
}
