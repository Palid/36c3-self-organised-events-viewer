import { useRef } from "preact/hooks";
import { fieldNoun } from "../../core/fields";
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
	savedSessions,
	setFacetSearch,
	toggleFacet,
	toggleFacetValue,
} from "../../state/store";
import { ChevronIcon } from "./icons";

function focusBeside(options: HTMLElement, staying: string[]) {
	const boxes = [
		...options.querySelectorAll<HTMLInputElement>("[type=checkbox]"),
	];
	const stays = (box: HTMLInputElement) => staying.includes(box.value);
	const focused = boxes.find((box) => box === document.activeElement);
	if (!focused || stays(focused)) return;
	const at = boxes.indexOf(focused);
	const target =
		boxes.slice(at).find(stays) ??
		boxes.slice(0, at).findLast(stays) ??
		options.previousElementSibling;
	(target as HTMLElement).focus();
}

function FacetOptions({
	field,
	chosen,
}: {
	field: FieldDef;
	chosen: string[];
}) {
	const { key } = field;
	const list = useRef<HTMLDivElement>(null);
	const options = facetOptions(
		countPool.value,
		key,
		fieldContext.value,
		chosen,
		savedSessions.value,
	);
	const long = options.length > LONG_LIST;
	const typed = facetSearch.value[key] ?? "";
	const find = `Find in ${fieldNoun(field)}`;
	// A short list has no search box, so text typed earlier must not narrow it.
	const shown = long ? matchingOptions(options, typed) : options;
	// Before the redraw: an option without sessions leaves the list when it is unticked or its last session ends, and focus would go with it.
	if (list.current) {
		focusBeside(
			list.current,
			shown.map((option) => option.value),
		);
	}
	return (
		<div class="filter-facets__options thin-scrollbar" ref={list}>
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
			{long && shown.length === 0 && (
				<p class="filter-facets__none">Nothing matches.</p>
			)}
			{shown.map((option) => (
				<label
					key={option.value}
					class={`filters__row filter-facets__option hoverable${option.swatch && ` swatch ${option.swatch}`}`}
				>
					<input
						type="checkbox"
						value={option.value}
						checked={chosen.includes(option.value)}
						onChange={() => toggleFacetValue(key, option.value)}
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
