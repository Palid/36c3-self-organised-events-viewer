import { effect } from "@preact/signals";
import { statusOf } from "../../core/time";
import { now, schedule } from "../../state/store";

// Without a scroll event for this long, in milliseconds, the list has come to rest.
const SCROLL_PAUSE = 150;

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

function isInView(list: HTMLElement, control: Element): boolean {
	const box = control.getBoundingClientRect();
	const frame = list.getBoundingClientRect();
	return (
		box.bottom > frame.top &&
		box.top < frame.bottom &&
		box.right > frame.left &&
		box.left < frame.right
	);
}

const isOver = (id: string | undefined): boolean =>
	schedule.value?.sessions.some(
		(session) => session.id === id && statusOf(session, now.value) === "over",
	) ?? false;

function rememberFocus(
	list: HTMLElement,
	isScrolling: () => boolean,
): (() => void) | null {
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
	// A visitor who scrolled away, or is scrolling now, is left alone. So is one on a touch screen, where the search leaves a focus ring, and one whose session ended: its row may be at the end of the list.
	const follows =
		focusVisible &&
		!isScrolling() &&
		isInView(list, focused) &&
		matchMedia("(hover: hover)").matches &&
		!isOver(buttons[row]?.dataset.session);

	return () => {
		if (document.activeElement !== document.body) return;
		const left = new Map(
			mainButtons(list).map((button) => [button.dataset.session, button]),
		);
		const button = nearestFirst
			.map(({ id }) => left.get(id))
			.find((found) => found !== undefined);
		const { scrollLeft, scrollTop } = list;
		const options = { focusVisible, preventScroll: true };
		const control = button && (controlsBeside(button)[place] ?? button);
		if (control) control.focus(options);
		else focusList(list, options);
		// The Fahrplan grid moves a focused block into view by itself. Writing an unchanged position would stop a smooth scroll.
		if (list.scrollLeft !== scrollLeft || list.scrollTop !== scrollTop) {
			list.scrollTo(scrollLeft, scrollTop);
		}
		if (follows) control?.scrollIntoView({ block: "nearest" });
	};
}

// The clock and new data can move a session to another group or take it away. Its row is then built anew, which would drop focus to the page.
export function keepFocus(list: HTMLElement): () => void {
	let scrolling: ReturnType<typeof setTimeout> | undefined;
	// The oldest supported browsers have no "scrollend" event.
	const onScroll = () => {
		clearTimeout(scrolling);
		scrolling = setTimeout(() => {
			scrolling = undefined;
		}, SCROLL_PAUSE);
	};
	list.addEventListener("scroll", onScroll, { passive: true });
	const stop = effect(() => {
		now.value;
		schedule.value;
		const restore = rememberFocus(list, () => scrolling !== undefined);
		if (restore) requestAnimationFrame(restore);
	});
	return () => {
		stop();
		clearTimeout(scrolling);
		list.removeEventListener("scroll", onScroll);
	};
}
