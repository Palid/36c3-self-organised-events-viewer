import { useRef } from "preact/hooks";
import {
	activeFields,
	filters,
	filtersMoved,
	resetFilters,
	setShowFinished,
	toggleFieldsPanel,
} from "../../state/store";
import { DataFooter } from "../shared/data-footer";
import { DayButtons } from "../shared/day-buttons";
import { FilterFacets } from "../shared/filter-facets";
import { FilterLanguage } from "../shared/filter-language";
import { FilterType } from "../shared/filter-type";
import { Logo } from "../shared/logo";

export function Sidebar() {
	const editButton = useRef<HTMLButtonElement>(null);
	const filterKeys = activeFields.value.filter;
	return (
		<aside class="sidebar no-scrollbar" aria-label="Day and filters">
			<div class="sidebar__brand">
				<Logo height={66} />
				<h1 class="display sidebar__title">Sessions</h1>
			</div>
			<DayButtons />
			{filterKeys.includes("language") && <FilterLanguage />}
			{filterKeys.includes("type") && <FilterType />}
			<FilterFacets />
			<div class="sidebar__more">
				<label class="hoverable sidebar__finished">
					<input
						type="checkbox"
						checked={filters.value.showFinished}
						onChange={(event) => setShowFinished(event.currentTarget.checked)}
					/>
					Show finished
				</label>
				<div class="sidebar__actions">
					<button
						ref={editButton}
						type="button"
						class="hoverable sidebar__action"
						onClick={toggleFieldsPanel}
					>
						Edit filters
					</button>
					{filtersMoved.value && (
						<button
							type="button"
							class="hoverable sidebar__action"
							onClick={() => {
								// The button disappears with the reset, which would drop keyboard focus to the page.
								editButton.current?.focus();
								resetFilters();
							}}
						>
							Reset
						</button>
					)}
				</div>
			</div>
			<DataFooter />
			<div class="sidebar__art" aria-hidden="true" />
		</aside>
	);
}
