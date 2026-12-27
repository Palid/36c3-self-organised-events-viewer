import { effect } from "@preact/signals";
import {
	GRID_NOW_OFFSET,
	JUMP_OFFSET,
	jumpMode,
	SPY_OFFSET,
} from "../../core/jump";
import {
	jumpSpy,
	layout,
	listChoices,
	setJumpSpy,
	view,
} from "../../state/store";
import { keepFocus } from "./list-focus";

// The offsets in the rules are pixels at this text size. The grid and its sticky room names grow with the visitor's own.
const DEFAULT_TEXT_SIZE = 16;

interface Position {
	top: number;
	range: number;
}

let list: HTMLElement | null = null;
let stopFollowing: (() => void) | null = null;
let jumpedTo: Position | null = null;

const positionOf = (list: HTMLElement): Position => ({
	top: list.scrollTop,
	range: list.scrollHeight - list.clientHeight,
});

const topInList = (list: HTMLElement, element: Element): number =>
	element.getBoundingClientRect().top - list.getBoundingClientRect().top;

function offsetOnScreen(pixels: number): number {
	if (jumpMode(view.value, layout.value) !== "grid") return pixels;
	const textSize = Number.parseFloat(
		getComputedStyle(document.documentElement).fontSize,
	);
	return (pixels * textSize) / DEFAULT_TEXT_SIZE;
}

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
	const limit = list.getBoundingClientRect().top + offsetOnScreen(SPY_OFFSET);
	const reached = [...list.querySelectorAll<HTMLElement>("[data-j]")].findLast(
		(element) => element.getBoundingClientRect().top <= limit,
	);
	if (reached?.dataset.j) setJumpSpy(reached.dataset.j);
}

export function setListElement(element: HTMLElement | null): void {
	stopFollowing?.();
	list?.removeEventListener("scroll", followScroll);
	list = element;
	if (!element) return;
	element.addEventListener("scroll", followScroll, { passive: true });
	let shown = "";
	const stopReset = effect(() => {
		const label = jumpSpy.value;
		const choices = listChoices.value;
		if (label !== "" && choices === shown) return;
		shown = choices;
		jumpedTo = null;
		element.scrollTop = 0;
		setJumpSpy("");
	});
	const stopKeeping = keepFocus(element);
	stopFollowing = () => {
		stopReset();
		stopKeeping();
	};
}

const firstBlockAt = (
	list: HTMLElement,
	mark: Element,
): HTMLElement | undefined => {
	const top = mark.getBoundingClientRect().top;
	const blocks = [...list.querySelectorAll("article")]
		.map((block) => ({ block, box: block.getBoundingClientRect() }))
		.toSorted((a, b) => a.box.top - b.box.top);
	return (
		blocks.find(({ box }) => box.top >= top) ??
		blocks.find(({ box }) => box.bottom > top)
	)?.block;
};

function showSideways(list: HTMLElement, element: Element): void {
	const { left, right } = list.getBoundingClientRect();
	const box = element.getBoundingClientRect();
	if (box.right > right) list.scrollLeft += box.right - right;
	else if (box.left < left) list.scrollLeft += box.left - left;
}

function focusPlace(list: HTMLElement, target: HTMLElement): void {
	const inGrid = jumpMode(view.value, layout.value) === "grid";
	const place = inGrid ? firstBlockAt(list, target) : target;
	const control = place?.querySelector<HTMLElement>(".cover");
	if (!place || !control) {
		target.tabIndex = -1;
		target.focus({ preventScroll: true });
		return;
	}
	control.focus({ preventScroll: true });
	if (inGrid) showSideways(list, place);
}

export function jumpTo(label: string): void {
	if (!list) return;
	const mode = jumpMode(view.value, layout.value);
	const toNowLine = mode === "grid" && label === "Now";
	const target = list.querySelector<HTMLElement>(
		toNowLine ? "[data-now]" : `[data-j="${label}"]`,
	);
	if (!target) return;
	if (mode !== "grid" && target === list.querySelector("[data-j]")) {
		list.scrollTop = 0;
	} else {
		list.scrollTop +=
			topInList(list, target) -
			offsetOnScreen(toNowLine ? GRID_NOW_OFFSET : JUMP_OFFSET[mode]);
	}
	setJumpSpy(label);
	focusPlace(list, target);
	jumpedTo = positionOf(list);
}
