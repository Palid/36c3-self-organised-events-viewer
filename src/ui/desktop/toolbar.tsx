import { scopeLabel } from "../../core/summaries";
import {
	activeFields,
	available,
	fieldsPanelOpen,
	savedOnly,
	savedSessions,
	searchText,
	setSearch,
	toggleFieldsPanel,
	toggleSavedOnly,
	toggleTheme,
} from "../../state/store";
import { ChevronIcon, SearchIcon, StarIcon, ThemeIcon } from "../shared/icons";

export function Toolbar() {
	return (
		<div class="toolbar">
			<div class="toolbar__search">
				<SearchIcon />
				<input
					type="search"
					class="toolbar__input"
					aria-label="Search sessions"
					placeholder="Search sessions"
					value={searchText.value}
					onInput={(event) => setSearch(event.currentTarget.value)}
				/>
				<button
					type="button"
					class="toolbar__scope toggle hoverable"
					aria-pressed={fieldsPanelOpen.value}
					aria-expanded={fieldsPanelOpen.value}
					title="Choose which fields search looks in"
					data-opens-fields
					onClick={toggleFieldsPanel}
				>
					{scopeLabel(activeFields.value.search, available.value)}
					<ChevronIcon />
				</button>
			</div>
			<div class="toolbar__buttons">
				<button
					type="button"
					class="toolbar__saved button toggle hoverable"
					aria-pressed={savedOnly.value}
					onClick={toggleSavedOnly}
				>
					<StarIcon filled={savedOnly.value} />
					<span>
						<span class="toolbar__saved-word">Saved </span>
						{savedSessions.value.length}
					</span>
				</button>
				<button
					type="button"
					class="toolbar__theme hoverable"
					aria-label="Switch between light and dark"
					onClick={toggleTheme}
				>
					<ThemeIcon />
				</button>
			</div>
		</div>
	);
}
