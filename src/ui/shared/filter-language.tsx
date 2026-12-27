import { languageCounts } from "../../core/summaries";
import type { LanguageGroup } from "../../core/types";
import {
	activeFields,
	countPool,
	filters,
	layout,
	toggleLanguage,
} from "../../state/store";

const GROUPS: [LanguageGroup, string][] = [
	["en", "English"],
	["de", "German"],
	["other", "Other / unspecified"],
];

export function FilterLanguage() {
	if (!activeFields.value.filter.includes("language")) return null;
	const counts = languageCounts(countPool.value);
	const Heading = layout.value === "desktop" ? "h2" : "h3";
	return (
		<fieldset class="filters__group filter-language" aria-label="Language">
			<Heading class="filters__heading">Language</Heading>
			{GROUPS.map(([group, name]) => (
				<label key={group} class="filters__row hoverable">
					<input
						type="checkbox"
						checked={filters.value.languages[group]}
						onChange={() => toggleLanguage(group)}
					/>
					<span class="filters__name">{name}</span>
					<span class="filters__count">{counts[group]}</span>
				</label>
			))}
		</fieldset>
	);
}
