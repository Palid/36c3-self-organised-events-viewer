import { batch, effect, signal, untracked } from "@preact/signals";
import { currentDay } from "../core/days";
import { refreshData } from "../data/loader";
import {
	closeFilters,
	closeSession,
	dataStatus,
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
import {
	dayToOpen,
	dayToWrite,
	formatUrl,
	type Layer,
	linkStep,
	nextStep,
	parseUrl,
} from "./url";

type Page = Pick<Window, "addEventListener" | "history" | "location">;

export function startHistory(page: Page = window): void {
	const { history, location } = page;
	// Sessions that are there before the loader starts do not come from the stored copy.
	const fresh = signal(schedule.value !== null);
	let settled = false;
	let goingBack = false;
	let linkedId: string | null = null;
	let leftOutDay: number | null = null;

	const layer = (): Layer | null => history.state?.sessions ?? null;

	const exists = (id: string | null) =>
		schedule.value?.sessions.some((s) => s.id === id) ?? false;

	const followLink = () => {
		if (linkedId === null) return;
		const id = linkedId;
		const step = linkStep({
			selected: selectedId.value === id,
			exists: exists(id),
			fresh: fresh.value,
		});
		if (step === "wait") return;
		linkedId = null;
		if (step === "open") openSession(id);
		if (step === "remove") closeSession();
		if (step === "abandon") {
			// Without the old id in the address, the next session gets its own entry.
			const rest = { ...parseUrl(location.search), session: null };
			const search = formatUrl(rest, new URLSearchParams(location.search));
			history.replaceState(history.state, "", search);
		}
	};

	const settle = () => {
		if (schedule.value === null) return;
		settled = true;
		const id = selectedId.value;
		if (!exists(id)) {
			const wanted = parseUrl(location.search).day ?? leftOutDay;
			const index = dayToOpen(wanted, schedule.value.days, now.value);
			if (index !== day.value) selectDay(index);
		}
		if (id === null) return;
		openSession(id);
		linkedId = id;
		followLink();
	};

	const read = () => {
		const address = parseUrl(location.search);
		linkedId = null;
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

	const writtenDay = () => {
		if (schedule.value === null) return parseUrl(location.search).day;
		const today = currentDay(schedule.value.days, now.value);
		const written = dayToWrite(day.value, leftOutDay, today);
		leftOutDay = written === null ? day.value : null;
		return written;
	};

	const write = () => {
		const id = selectedId.value;
		const session = fresh.value && !exists(id) ? null : id;
		const search = formatUrl(
			{
				day: writtenDay(),
				view: view.value,
				text: searchText.value,
				session,
			},
			new URLSearchParams(location.search),
		);
		const step = nextStep(
			{ layer: layer(), session: parseUrl(location.search).session },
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
		if (fresh.value || schedule.value === null) return;
		dataStatus.value;
		// Joins the refresh that is running, or the one the loader starts right after it shows the stored copy.
		untracked(refreshData).then(() => {
			if (dataStatus.value.problem === null) fresh.value = true;
		});
	});
	effect(() => {
		if (schedule.value !== null && !settled) untracked(() => batch(settle));
		// Read here, because the link must also be followed when these change.
		selectedId.value;
		fresh.value;
		untracked(() => batch(followLink));
		write();
	});
	page.addEventListener("popstate", () => {
		// After closing through the interface, the entry below takes over what changed meanwhile, such as another day.
		if (goingBack) goingBack = false;
		else batch(read);
		write();
	});
}
