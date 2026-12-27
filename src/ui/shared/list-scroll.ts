import { effect } from "@preact/signals";
import {
	GRID_NOW_OFFSET,
	JUMP_OFFSET,
	jumpMode,
	SPY_OFFSET,
} from "../../core/jump";
import { day, jumpSpy, layout, setJumpSpy, view } from "../../state/store";

interface Position {
	top: number;
	range: number;
}

let list: HTMLElement | null = null;
let stopReset: (() => void) | null = null;
let jumpedTo: Position | null = null;

const positionOf = (list: HTMLElement): Position => ({
	top: list.scrollTop,
	range: list.scrollHeight - list.clientHeight,
});

const topInList = (list: HTMLElement, element: Element): number =>
	element.getBoundingClientRect().top - list.getBoundingClientRect().top;

function followScroll(): void {
	if (!list) return;
	if (jumpedTo) {
		const position = positionOf(list);
		const moved = Math.abs(position.top - jumpedTo.top);
		const resized = Math.abs(position.range - jumpedTo.range);
		// The browser moves the list when its content changes, but never further than the content changed. The pixel is for rounding.
		if (moved <= resized + 1) {
			if (resized) jumpedTo = position;
			return;
		}
		jumpedTo = null;
	}
	const limit = list.getBoundingClientRect().top + SPY_OFFSET;
	const reached = [...list.querySelectorAll<HTMLElement>("[data-j]")].findLast(
		(element) => element.getBoundingClientRect().top <= limit,
	);
	if (reached?.dataset.j) setJumpSpy(reached.dataset.j);
}

export function setListElement(element: HTMLElement | null): void {
	stopReset?.();
	list?.removeEventListener("scroll", followScroll);
	list = element;
	if (!element) return;
	element.addEventListener("scroll", followScroll, { passive: true });
	let shown = "";
	stopReset = effect(() => {
		const label = jumpSpy.value;
		const next = `${view.value} ${day.value}`;
		if (label !== "" && next === shown) return;
		shown = next;
		jumpedTo = null;
		element.scrollTop = 0;
		setJumpSpy("");
	});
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
	} else {
		list.scrollTop +=
			topInList(list, target) -
			(toNowLine ? GRID_NOW_OFFSET : JUMP_OFFSET[mode]);
	}
	jumpedTo = positionOf(list);
	setJumpSpy(label);
}
