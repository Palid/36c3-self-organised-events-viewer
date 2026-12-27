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
		const onClick = (event: MouseEvent) => {
			if (event.target === dialog) latestOnClose.current();
		};
		dialog.addEventListener("cancel", onCancel);
		dialog.addEventListener("click", onClick);
		dialog.showModal();
		return () => {
			dialog.removeEventListener("cancel", onCancel);
			dialog.removeEventListener("click", onClick);
			dialog.close();
		};
	}, [open]);

	return ref;
}
