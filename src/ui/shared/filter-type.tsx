import { TYPE_LABEL } from "../../core/fields";
import { typeCounts } from "../../core/summaries";
import type { SessionType } from "../../core/types";
import {
	activeFields,
	countPool,
	filters,
	layout,
	toggleType,
} from "../../state/store";
import { Citizen } from "./citizen";

export function FilterType() {
	if (!activeFields.value.filter.includes("type")) return null;
	const counts = typeCounts(countPool.value);
	const Heading = layout.value === "desktop" ? "h2" : "h3";
	return (
		<fieldset class="filters__group filter-type" aria-label="Type">
			<Heading class="filters__heading">Type</Heading>
			{(Object.keys(TYPE_LABEL) as SessionType[]).map((type) => (
				<label key={type} class="filters__row hoverable">
					<input
						type="checkbox"
						checked={filters.value.types[type]}
						onChange={() => toggleType(type)}
					/>
					<Citizen type={type} size={26} />
					<span class="filters__name">{TYPE_LABEL[type]}</span>
					<span class="filters__count">{counts[type]}</span>
				</label>
			))}
		</fieldset>
	);
}
