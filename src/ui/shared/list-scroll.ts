import {
	GRID_NOW_OFFSET,
	JUMP_OFFSET,
	jumpMode,
	SPY_OFFSET,
} from "../../core/jump";
import { layout, setJumpSpy, view } from "../../state/store";

let list: HTMLElement | null = null;

const topInList = (list: HTMLElement, element: Element): number =>
	element.getBoundingClientRect().top - list.getBoundingClientRect().top;

function followScroll(): void {
	if (!list) return;
	const limit = list.getBoundingClientRect().top + SPY_OFFSET;
	const reached = [...list.querySelectorAll<HTMLElement>("[data-j]")].findLast(
		(element) => element.getBoundingClientRect().top <= limit,
	);
	if (reached?.dataset.j) setJumpSpy(reached.dataset.j);
}

export function setListElement(element: HTMLElement | null): void {
	list?.removeEventListener("scroll", followScroll);
	list = element;
	list?.addEventListener("scroll", followScroll, { passive: true });
	setJumpSpy("");
}

export function jumpTo(label: string): void {
	if (!list) return;
	const mode = jumpMode(view.value, layout.value);
	const toNowLine = mode === "grid" && label === "Now";
	const target = list.querySelector(
		toNowLine ? "[data-now]" : `[data-j="${label}"]`,
	);
	if (!target) return;
	if (mode !== "grid" && target === list.querySelector("[data-j]")) {
		list.scrollTop = 0;
		return;
	}
	list.scrollTop +=
		topInList(list, target) - (toNowLine ? GRID_NOW_OFFSET : JUMP_OFFSET[mode]);
}
