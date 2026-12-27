import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";
import { ChevronIcon } from "./icons";

interface DisclosureProps {
	label: string;
	children: ComponentChildren;
}

export function Disclosure({ label, children }: DisclosureProps) {
	const box = useRef<HTMLDetailsElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const running = useRef<Animation | null>(null);

	const toggle = (event: MouseEvent) => {
		const details = box.current;
		const inner = content.current;
		if (!details || !inner) return;

		if (running.current) {
			event.preventDefault();
			const { moving } = details.dataset;
			details.dataset.moving = moving === "closing" ? "opening" : "closing";
			running.current.reverse();
			return;
		}
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

		event.preventDefault();
		const closing = details.open;
		details.dataset.moving = closing ? "closing" : "opening";
		// The browser hides the content of a closed element, so it stays open until the end.
		details.open = true;
		const { height } = inner.getBoundingClientRect();
		const animation = inner.animate(
			[
				{ height: "0px", opacity: 0 },
				{ height: `${height}px`, opacity: 1 },
			],
			{
				duration: 200,
				easing: "ease-in-out",
				direction: closing ? "reverse" : "normal",
				fill: "both",
			},
		);
		running.current = animation;
		animation.onfinish = () => {
			details.open = details.dataset.moving === "opening";
			delete details.dataset.moving;
			running.current = null;
			animation.cancel();
		};
	};

	return (
		<details class="disclosure" ref={box}>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: a summary is a control, and key presses reach it as clicks */}
			<summary class="disclosure__summary hoverable" onClick={toggle}>
				<span class="disclosure__label">{label}</span>
				<ChevronIcon />
			</summary>
			<div class="disclosure__content" ref={content}>
				{children}
			</div>
		</details>
	);
}
