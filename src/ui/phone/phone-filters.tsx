import { useRef } from "preact/hooks";
import {
	closeFilters,
	fieldsPanelOpen,
	filters,
	filtersMoved,
	filtersOpen,
	resetFilters,
	setShowFinished,
	shownCount,
	toggleFieldsPanel,
} from "../../state/store";
import { DataFooter } from "../shared/data-footer";
import { FilterFacets } from "../shared/filter-facets";
import { FilterLanguage } from "../shared/filter-language";
import { FilterType } from "../shared/filter-type";
import { ResultStatus } from "../shared/result-status";
import { useModal } from "../shared/use-modal";

const filtersButton = () =>
	document.querySelector<HTMLElement>(".phone-bottom-bar__filters");

export function PhoneFilters() {
	const ref = useModal(filtersOpen.value, closeFilters, filtersButton);
	return (
		<dialog class="phone-filters" aria-label="Filters" ref={ref}>
			{filtersOpen.value && <Sheet />}
			{/* The page's own status region is inert behind the sheet. This one stays mounted, so opening the sheet announces nothing. */}
			<ResultStatus />
		</dialog>
	);
}

function Sheet() {
	const title = useRef<HTMLHeadingElement>(null);
	const count = shownCount.value;
	return (
		<div class="phone-filters__sheet">
			<div class="phone-filters__head">
				<h2 class="phone-filters__title display" tabIndex={-1} ref={title}>
					Filters
				</h2>
				{filtersMoved.value && (
					<button
						type="button"
						class="phone-filters__link hoverable"
						onClick={() => {
							resetFilters();
							title.current?.focus();
						}}
					>
						Reset filters
					</button>
				)}
			</div>
			<div class="phone-filters__body no-scrollbar">
				<FilterLanguage />
				<FilterType />
				<FilterFacets />
				<div class="phone-filters__more">
					<label class="phone-filters__finished hoverable">
						<input
							type="checkbox"
							checked={filters.value.showFinished}
							onChange={(event) => setShowFinished(event.currentTarget.checked)}
						/>
						<span>Show finished sessions</span>
					</label>
					<button
						type="button"
						class="phone-filters__link hoverable"
						aria-expanded={fieldsPanelOpen.value}
						onClick={toggleFieldsPanel}
					>
						Edit filters
					</button>
					<div class="phone-filters__data">
						<DataFooter />
					</div>
				</div>
			</div>
			<div class="phone-filters__foot">
				<button
					type="button"
					class="phone-filters__show button-main"
					onClick={closeFilters}
				>
					{count === 1 ? "Show 1 session" : `Show ${count} sessions`}
				</button>
			</div>
		</div>
	);
}
