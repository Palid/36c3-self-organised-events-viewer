import { useRef } from "preact/hooks";
import { BY_TIME } from "../../core/query";
import { sortNote } from "../../core/table";
import type { View } from "../../core/types";
import {
	activeSort,
	fieldsPanelOpen,
	setView,
	sortByTime,
	toggleFieldsPanel,
	view,
} from "../../state/store";
import { ChevronIcon } from "../shared/icons";
import { JumpBar } from "../shared/jump-bar";

const VIEWS: [View, string][] = [
	["list", "List"],
	["table", "Table"],
	["plan", "Fahrplan"],
];

export function ViewBar() {
	const fieldsButton = useRef<HTMLButtonElement>(null);
	const table = view.value === "table";
	return (
		<div class="view-bar">
			{table && activeSort.value.key !== BY_TIME.key ? (
				<div class="view-bar__sorted">
					<span>{sortNote(activeSort.value)}</span>
					<button
						type="button"
						class="view-bar__by-time hoverable"
						onClick={() => {
							// The button disappears with the sort, which would drop keyboard focus to the page.
							fieldsButton.current?.focus();
							sortByTime();
						}}
					>
						Back to time order
					</button>
				</div>
			) : (
				<JumpBar />
			)}
			<div class="view-bar__controls">
				{table && (
					<button
						ref={fieldsButton}
						type="button"
						class="view-bar__fields button toggle hoverable"
						aria-pressed={fieldsPanelOpen.value}
						aria-expanded={fieldsPanelOpen.value}
						data-opens-fields
						onClick={toggleFieldsPanel}
					>
						Fields
						<ChevronIcon />
					</button>
				)}
				<fieldset class="view-bar__views" aria-label="View">
					{VIEWS.map(([id, label]) => (
						<button
							key={id}
							type="button"
							class="view-bar__view toggle hoverable"
							aria-pressed={view.value === id}
							onClick={() => setView(id)}
						>
							{label}
						</button>
					))}
				</fieldset>
			</div>
		</div>
	);
}
