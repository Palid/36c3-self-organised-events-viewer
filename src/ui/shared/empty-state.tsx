import { dayPhase, nearestDayWithSessions } from "../../core/days";
import { type EmptyFix, emptyState } from "../../core/messages";
import {
	activeFilters,
	clearFacet,
	day,
	daySessions,
	layout,
	now,
	planCardGroups,
	query,
	savedOnly,
	schedule,
	searchEveryField,
	searchText,
	selectDay,
	sessions,
	setShowFinished,
	setView,
	showAllFilters,
	showEverything,
	timeline,
	view,
} from "../../state/store";

// The button goes away with its message, so focus moves on to the first session it revealed.
export async function revealSessions(
	button: HTMLElement,
	reveal: () => void | Promise<void>,
): Promise<void> {
	const list = button.parentElement?.parentElement as HTMLElement;
	const sessions = () => [...list.querySelectorAll<HTMLElement>(".cover")];
	const before = sessions();
	await reveal();
	requestAnimationFrame(() => {
		if (button.isConnected || document.activeElement !== document.body) return;
		const revealed = sessions().find((session) => !before.includes(session));
		if (!revealed) list.tabIndex = -1;
		(revealed ?? list).focus();
	});
}

const otherDayWithSessions = () =>
	nearestDayWithSessions(sessions.value, schedule.value?.days ?? [], day.value);

export const currentEmptyState = () =>
	emptyState({
		grid: layout.value === "desktop" && view.value === "plan",
		day: day.value,
		phase: dayPhase(daySessions.value, now.value),
		text: searchText.value,
		savedOnly: savedOnly.value,
		showFinished: activeFilters.value.showFinished,
		visible: query.value.visible.length,
		hiddenByFilters: query.value.hiddenByFilters,
		foundElsewhere: query.value.foundElsewhere,
		gridHeight: timeline.value.height,
		cardGroups:
			layout.value === "phone" && view.value === "plan"
				? planCardGroups.value.length
				: null,
		roomsChosen: (activeFilters.value.facets.room?.length ?? 0) > 0,
		otherDay: otherDayWithSessions(),
	});

export function EmptyState() {
	const state = currentEmptyState();
	if (state === null) return null;

	const fixes: Record<EmptyFix, () => void> = {
		"widen-filters": showAllFilters,
		"search-every-field": searchEveryField,
		"show-all": showEverything,
		"show-finished": () => setShowFinished(true),
		"go-to-day": () => {
			const otherDay = otherDayWithSessions();
			if (otherDay !== null) selectDay(otherDay);
		},
		"main-halls": () => clearFacet("room"),
		"show-list": () => setView("list"),
	};

	return (
		<div class="empty-state">
			<h2 class="empty-state__head display">{state.head}</h2>
			<p class="empty-state__text">{state.text}</p>
			<button
				type="button"
				class="empty-state__button"
				onClick={({ currentTarget }) =>
					revealSessions(currentTarget, fixes[state.fix])
				}
			>
				{state.action}
			</button>
		</div>
	);
}
