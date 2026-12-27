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
	const open = viewMenuOpen.value;

	useLayoutEffect(() => {
		if (!open) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") closeViewMenu();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("keydown", onKeyDown);
			opener.current?.focus();
		};
	}, [open]);

	return (
		<>
			<div class="phone-view-bar">
				<JumpBar />
				<div class="phone-view-bar__view">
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
					type="button"
					class="phone-view-bar__outside"
					aria-label="Close the view menu"
					onClick={closeViewMenu}
				/>
			)}
		</>
	);
}
