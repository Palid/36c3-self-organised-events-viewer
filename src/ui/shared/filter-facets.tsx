import { facetOptions } from "../../core/query";
import { facetSummary, LONG_LIST, matchingOptions } from "../../core/summaries";
import type { FieldDef } from "../../core/types";
import {
	activeFields,
	available,
	countPool,
	facetSearch,
	fieldContext,
	filters,
	openFacet,
	setFacetSearch,
	toggleFacet,
	toggleFacetValue,
} from "../../state/store";
import { ChevronIcon } from "./icons";

// An unticked option with no sessions leaves the list, and focus would go with it.
function focusBeside(row: Element) {
	const target =
		row.nextElementSibling?.querySelector("input") ??
		row.previousElementSibling?.querySelector("input") ??
		row.parentElement?.previousElementSibling;
	(target as HTMLElement).focus();
}

function FacetOptions({
	field: { key, label },
	chosen,
}: {
	field: FieldDef;
	chosen: string[];
}) {
	const options = facetOptions(
		countPool.value,
		key,
		fieldContext.value,
		chosen,
	);
	const long = options.length > LONG_LIST;
	const typed = facetSearch.value[key] ?? "";
	const find = `Find in ${label.toLowerCase()}`;
	// A short list has no search box, so text typed earlier must not narrow it.
	const shown = long ? matchingOptions(options, typed) : options;
	return (
		<div class="filter-facets__options thin-scrollbar">
			{long && (
				<input
					type="search"
					class="filter-facets__find"
					aria-label={find}
					placeholder={find}
					value={typed}
					onInput={(event) => setFacetSearch(key, event.currentTarget.value)}
				/>
			)}
			{shown.map((option) => (
				<label
					key={option.value}
					class={`filters__row filter-facets__option hoverable${option.swatch && ` swatch ${option.swatch}`}`}
				>
					<input
						type="checkbox"
						checked={chosen.includes(option.value)}
						onChange={({ currentTarget }) => {
							if (!option.count) {
								focusBeside(currentTarget.closest("label") as Element);
							}
							toggleFacetValue(key, option.value);
						}}
					/>
					<span class="filters__name">{option.label}</span>
					<span class="filters__count">{option.count}</span>
				</label>
			))}
		</div>
	);
}

function Facet({ field }: { field: FieldDef }) {
	const chosen = filters.value.facets[field.key] ?? [];
	const summary = facetSummary(
		chosen,
		(value) => field.optionLabel?.(value) ?? value,
	);
	const open = openFacet.value === field.key;
	return (
		<div>
			<button
				type="button"
				class="filter-facets__toggle hoverable"
				aria-expanded={open}
				onClick={() => toggleFacet(field.key)}
			>
				<span class="filter-facets__label">{field.label}</span>
				<span class={`filter-facets__summary${summary.set ? " is-set" : ""}`}>
					{summary.text}
				</span>
				<ChevronIcon />
			</button>
			{open && <FacetOptions field={field} chosen={chosen} />}
		</div>
	);
}

export function FilterFacets() {
	const sections = available.value.filter(
		(field) =>
			!field.ownSection && activeFields.value.filter.includes(field.key),
	);
	if (!sections.length) return null;
	return (
		<div class="filter-facets">
			{sections.map((field) => (
				<Facet key={field.key} field={field} />
			))}
		</div>
	);
}
