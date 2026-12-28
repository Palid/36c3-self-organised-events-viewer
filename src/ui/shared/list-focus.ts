import { effect } from "@preact/signals";
import { now, schedule } from "../../state/store";

export function focusList(list: HTMLElement, options?: FocusOptions): void {
	list.tabIndex = -1;
	list.focus(options);
	// Left in place, the attribute would let every click in the list focus it.
	list.addEventListener("blur", () => list.removeAttribute("tabindex"), {
		once: true,
	});
}

const mainButtons = (list: HTMLElement): HTMLElement[] => [
	...list.querySelectorAll<HTMLElement>("[data-session]"),
];

const controlsBeside = (element: Element): HTMLElement[] => [
	...(element
		.closest("article, tr")
		?.querySelectorAll<HTMLElement>("button, a") ?? []),
];

type Ids = (string | undefined)[];

// Sessions that come or go do not count, only those that changed sides.
function hasMoved(id: string | undefined, before: Ids, after: Ids): boolean {
	const above = new Set(before.slice(0, before.indexOf(id)));
	const below = new Set(before.slice(before.indexOf(id) + 1));
	const place = after.indexOf(id);
	return after.some((other, index) =>
		index < place ? below.has(other) : above.has(other),
	);
}

function rememberFocus(list: HTMLElement): (() => void) | null {
	const focused = document.activeElement;
	if (!(focused instanceof HTMLElement) || !list.contains(focused)) return null;
	const controls = controlsBeside(focused);
	const buttons = mainButtons(list);
	const row = buttons.findIndex((button) => controls.includes(button));
	if (row < 0) return null;

	const place = controls.indexOf(focused);
	const nearestFirst = buttons
		.map(({ dataset }, index) => ({
			id: dataset.session,
			distance: Math.abs(index - row),
			index,
		}))
		.toSorted((a, b) => a.distance - b.distance || b.index - a.index);
	const focusVisible = focused.matches(":focus-visible");
	const session = buttons[row]?.dataset.session;
	const before = buttons.map(({ dataset }) => dataset.session);
	const { scrollLeft: oldLeft, scrollTop: oldTop } = list;
	const show = (control: HTMLElement) => {
		if (focusVisible) control.scrollIntoView({ block: "nearest" });
	};

	return () => {
		const remaining = mainButtons(list);
		// Where moveBefore() exists, a row that moves within its group keeps the focus, and Chromium scrolls it to the middle of the list.
		if (document.activeElement === focused) {
			const after = remaining.map(({ dataset }) => dataset.session);
			if (!hasMoved(session, before, after)) return;
			list.scrollTo(oldLeft, oldTop);
			show(focused);
			return;
		}
		if (document.activeElement !== document.body) return;
		const left = new Map(
			remaining.map((button) => [button.dataset.session, button]),
		);
		const button = nearestFirst
			.map(({ id }) => left.get(id))
			.find((found) => found !== undefined);
		const { scrollLeft, scrollTop } = list;
		const options = { focusVisible, preventScroll: true };
		const control = button && (controlsBeside(button)[place] ?? button);
		if (control) control.focus(options);
		else focusList(list, options);
		// The Fahrplan grid moves a focused block into view by itself.
		list.scrollTo(scrollLeft, scrollTop);
		if (control) show(control);
	};
}

// The clock and new data can move a session to another group or take it away. Its row is then built anew, which would drop focus to the page.
export const keepFocus = (list: HTMLElement): (() => void) =>
	effect(() => {
		now.value;
		schedule.value;
		const restore = rememberFocus(list);
		if (restore) requestAnimationFrame(restore);
	});
