import { useLayoutEffect, useRef } from "preact/hooks";
import type { View } from "../../core/types";
import {
	closeViewMenu,
	setView,
	toggleViewMenu,
	view,
	viewMenuOpen,
} from "../../state/store";
import { ChevronIcon } from "../shared/icons";
import { JumpBar } from "../shared/jump-bar";

const VIEWS: [View, string, string][] = [
	["list", "List", "Full titles and rooms"],
	["table", "Condensed", "Two lines a session"],
	["plan", "Fahrplan", "Main hall talks, coloured by track"],
];

export function PhoneViewBar() {
	const opener = useRef<HTMLButtonElement>(null);
	const control = useRef<HTMLDivElement>(null);
	const outside = useRef<HTMLButtonElement>(null);
	const open = viewMenuOpen.value;

	useLayoutEffect(() => {
		if (!open) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") closeViewMenu();
		};
		const onFocusIn = ({ target }: FocusEvent) => {
			if (target === outside.current) return;
			if (!control.current?.contains(target as Node)) closeViewMenu();
		};
		document.addEventListener("keydown", onKeyDown);
		document.addEventListener("focusin", onFocusIn);
		return () => {
			document.removeEventListener("keydown", onKeyDown);
			document.removeEventListener("focusin", onFocusIn);
			// Focus that has already moved on stays where the visitor put it.
			if (document.activeElement === document.body) opener.current?.focus();
		};
	}, [open]);

	return (
		<>
			<div class="phone-view-bar">
				<JumpBar />
				<div ref={control} class="phone-view-bar__view">
					<button
						ref={opener}
						type="button"
						class="phone-view-bar__open"
						aria-expanded={open}
						onClick={toggleViewMenu}
					>
						View
						<ChevronIcon />
					</button>
					{open && (
						<div class="phone-view-bar__menu">
							{VIEWS.map(([id, label, note]) => (
								<button
									key={id}
									type="button"
									class="phone-view-bar__choice toggle"
									aria-pressed={view.value === id}
									onClick={() => setView(id)}
								>
									<span class="phone-view-bar__label">{label}</span>
									<span class="phone-view-bar__note">{note}</span>
								</button>
							))}
						</div>
					)}
				</div>
			</div>
			{open && (
				<button
					ref={outside}
					type="button"
					class="phone-view-bar__outside"
					tabIndex={-1}
					aria-label="Close the view menu"
					onClick={closeViewMenu}
				/>
			)}
		</>
	);
}
