import { useLayoutEffect, useRef } from "preact/hooks";
import { activeJump, jumpLabels, jumpMode } from "../../core/jump";
import {
	activeSort,
	detailsOpen,
	jumpSpy,
	layout,
	listGroups,
	now,
	planCardGroups,
	tableGroups,
	timeline,
	view,
} from "../../state/store";
import { jumpTo } from "./list-scroll";

function reveal(bar: HTMLElement, button: Element | null): void {
	if (!button) return;
	const previous = button.previousElementSibling;
	const next = button.nextElementSibling;
	if (!previous) {
		bar.scrollLeft = 0;
	} else if (!next) {
		bar.scrollLeft = bar.scrollWidth;
	} else {
		// The neighbours stay in sight too, so a mouse without sideways scrolling can reach every label.
		const box = bar.getBoundingClientRect();
		const own = button.getBoundingClientRect();
		const start = previous.getBoundingClientRect().left;
		const end = next.getBoundingClientRect().right;
		const limit =
			box.right - Number.parseFloat(getComputedStyle(bar).paddingRight);
		if (end - start > limit - box.left) {
			bar.scrollLeft += (own.left + own.right - box.left - limit) / 2;
		} else if (end > limit) {
			bar.scrollLeft += end - limit;
		} else if (start < box.left) {
			bar.scrollLeft += start - box.left;
		}
	}
}

export function JumpBar() {
	const bar = useRef<HTMLElement>(null);
	const onPhone = layout.value === "phone";
	const labels = jumpLabels(jumpMode(view.value, layout.value), {
		listGroups: listGroups.value,
		rowGroups:
			onPhone && view.value === "plan"
				? planCardGroups.value
				: tableGroups.value,
		timeline: timeline.value,
		now: now.value,
		sort: activeSort.value,
	});
	const active = activeJump(labels, jumpSpy.value);
	const shown = `${active} ${labels.join()}`;

	useLayoutEffect(() => {
		const element = bar.current;
		if (!element) return;
		const keepInSight = () =>
			reveal(element, element.querySelector('[aria-pressed="true"]'));
		keepInSight();
		// Browsers report an error when the sessions arrive during a ResizeObserver callback, so this follows what changes the width.
		window.addEventListener("resize", keepInSight, { passive: true });
		document.fonts.addEventListener("loadingdone", keepInSight);
		return () => {
			window.removeEventListener("resize", keepInSight);
			document.fonts.removeEventListener("loadingdone", keepInSight);
		};
	}, [shown, view.value, detailsOpen.value]);

	return (
		<nav
			ref={bar}
			aria-label="Jump to a time"
			class="jump-bar no-scrollbar"
			onWheel={({ currentTarget, deltaX, deltaY, shiftKey }) => {
				// With Shift, or on a trackpad, the browser already scrolls sideways.
				if (deltaX === 0 && !shiftKey) currentTarget.scrollLeft += deltaY;
			}}
		>
			{labels.map((label) => (
				<button
					key={label}
					type="button"
					class={`jump-bar__button${onPhone ? "" : " hoverable"}`}
					aria-pressed={label === active}
					onClick={() => jumpTo(label)}
					onFocus={({ currentTarget }) => {
						// Moving the bar under a pressed pointer would lose the click.
						if (bar.current && currentTarget.matches(":focus-visible")) {
							reveal(bar.current, currentTarget);
						}
					}}
				>
					{label}
				</button>
			))}
		</nav>
	);
}
