import { useLayoutEffect, useRef } from "preact/hooks";

const find = (selector: string) =>
	document.querySelector<HTMLElement>(selector);

function counterpart(before: Element): HTMLElement | null {
	if (before.matches(".toolbar__input, .phone-bottom-bar__input")) {
		return find(".toolbar__input, .phone-bottom-bar__input");
	}
	if (before.closest(".phone-details, .details-pane")) {
		return find(".details-pane .details-body__title") ?? find("main .cover");
	}
	const row = before
		.closest("article, tr")
		?.querySelector<HTMLElement>("[data-session]");
	const id = CSS.escape(row?.dataset.session ?? "");
	return (
		find(`main [data-session="${id}"]`) ?? find(".sidebar :is(button, input)")
	);
}

// Another layout is built anew, so the focused control goes away and focus would drop to the page.
export function useFocusAcrossLayouts(layout: string): void {
	const shown = useRef(layout);
	const before = useRef<Element | null>(null);
	const focusVisible = useRef(false);
	// Before the redraw, while the old layout is still there.
	if (shown.current !== layout) {
		shown.current = layout;
		before.current = document.activeElement;
		focusVisible.current = before.current?.matches(":focus-visible") ?? false;
	}

	useLayoutEffect(() => {
		const lost = before.current;
		before.current = null;
		if (!lost || lost === document.body) return;
		if (document.activeElement !== document.body) return;
		const target = counterpart(lost);
		target?.focus({ focusVisible: focusVisible.current });
		target?.scrollIntoView({ block: "nearest" });
	}, [layout]);
}
