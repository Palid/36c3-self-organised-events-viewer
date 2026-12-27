import {
	savedOnly,
	savedSessions,
	toggleSavedOnly,
	toggleTheme,
} from "../../state/store";
import { DayButtons } from "../shared/day-buttons";
import { StarIcon, ThemeIcon } from "../shared/icons";
import { Logo } from "../shared/logo";

export function PhoneHeader() {
	return (
		<header class="phone-header sidebar">
			<div class="phone-header__top">
				<Logo height={46} />
				<h1 class="phone-header__title display">Sessions</h1>
				<button
					type="button"
					class="phone-header__saved toggle hoverable"
					aria-pressed={savedOnly.value}
					onClick={toggleSavedOnly}
				>
					<StarIcon filled={savedOnly.value} />
					<span class="visually-hidden">Show saved only</span>{" "}
					{savedSessions.value.length}
				</button>
				<button
					type="button"
					class="phone-header__theme hoverable"
					aria-label="Switch between light and dark"
					onClick={toggleTheme}
				>
					<ThemeIcon />
				</button>
			</div>
			<DayButtons />
		</header>
	);
}
