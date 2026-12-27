import { batch, effect, untracked } from "@preact/signals";
import {
	closeFilters,
	closeSession,
	day,
	filtersOpen,
	now,
	openFilters,
	openSession,
	schedule,
	searchText,
	selectDay,
	selectedId,
	setSearch,
	setView,
	view,
} from "./store";
import { dayToOpen, formatUrl, type Layer, nextStep, parseUrl } from "./url";

type Page = Pick<Window, "addEventListener" | "history" | "location">;

export function startHistory(page: Page = window): void {
	const { history, location } = page;
	let settled = false;
	let goingBack = false;

	const layer = (): Layer | null => history.state?.sessions ?? null;

	const existingSession = () =>
		schedule.value?.sessions.find((s) => s.id === selectedId.value);

	const settle = () => {
		if (schedule.value === null) return;
		settled = true;
		const session = existingSession();
		if (session) {
			openSession(session.id);
			return;
		}
		closeSession();
		const wanted = parseUrl(location.search).day;
		const index = dayToOpen(wanted, schedule.value.days, now.value);
		if (index !== day.value) selectDay(index);
	};

	const read = () => {
		const address = parseUrl(location.search);
		if (address.view !== null && address.view !== view.value) {
			setView(address.view);
		}
		setSearch(address.text);
		if (address.session === null) closeSession();
		else openSession(address.session);
		if (layer() === "filters") openFilters();
		else closeFilters();
		settle();
	};

	const write = () => {
		const address = parseUrl(location.search);
		const session =
			schedule.value === null
				? selectedId.value
				: (existingSession()?.id ?? null);
		const search = formatUrl(
			{
				day: schedule.value === null ? address.day : day.value,
				view: view.value,
				text: searchText.value,
				session,
			},
			new URLSearchParams(location.search),
		);
		const step = nextStep(
			{ layer: layer(), session: address.session },
			{ filters: filtersOpen.value, session },
		);
		if (goingBack) return;
		if (step === "back") {
			goingBack = true;
			history.back();
		} else if (step !== "replace") {
			history.pushState({ sessions: step }, "", search);
		} else if (search !== location.search) {
			history.replaceState(history.state, "", search);
		}
	};

	batch(read);
	effect(() => {
		if (schedule.value !== null && !settled) untracked(() => batch(settle));
		write();
	});
	page.addEventListener("popstate", () => {
		// After closing through the interface, the entry below takes over what changed meanwhile, such as another day.
		if (goingBack) goingBack = false;
		else batch(read);
		write();
	});
}
