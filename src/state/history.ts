import { batch, effect, signal, untracked } from "@preact/signals";
import { currentDay } from "../core/days";
import { refreshData } from "../data/loader";
import {
	closeFieldsPanel,
	closeFilters,
	closeSession,
	closeSkipped,
	dataStatus,
	day,
	daySessions,
	fieldsPanelOpen,
	filtersOpen,
	layout,
	now,
	openFilters,
	openSession,
	schedule,
	searchText,
	selectDay,
	selectedId,
	setSearch,
	setView,
	skippedOpen,
	view,
} from "./store";
import {
	dayToOpen,
	dayToWrite,
	differsOnlyInText,
	formatUrl,
	type Layer,
	linkStep,
	nextStep,
	overlayToClose,
	parseUrl,
} from "./url";

const TYPING_PAUSE = 250;

type Page = Pick<Window, "addEventListener" | "history" | "location">;

export function startHistory(page: Page = window): void {
	const { history, location } = page;
	// Sessions that are there before the loader starts do not come from the stored copy.
	const fresh = signal(schedule.value !== null);
	let settled = false;
	let travelling = false;
	let lastLayer: Layer | null = null;
	let typing: ReturnType<typeof setTimeout> | undefined;
	let linkedId: string | null = null;
	let dayWithoutLink: number | null = null;
	let leftOutDay: number | null = null;
	let runningId: string | null = null;

	const layer = (): Layer | null => history.state?.sessions ?? null;

	const save = (
		how: "pushState" | "replaceState",
		state: unknown,
		search: string,
	) => {
		try {
			history[how](state, "", search);
		} catch {
			// Safari refuses more than 100 changes in 10 seconds. The next update writes the current state.
		}
	};

	const find = (id: string | null) =>
		schedule.value?.sessions.find((s) => s.id === id);
	const exists = (id: string | null) => find(id) !== undefined;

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
		if (step === "open") {
			const shown = day.value;
			openSession(id);
			// The session brings its own day, unless the address or the visitor chose one.
			if (shown !== dayWithoutLink) day.value = shown;
		}
		if (step === "remove") closeSession();
		if (step === "abandon") {
			// Without the old id in the address, the next session gets its own entry.
			const rest = { ...parseUrl(location.search), session: null };
			const search = formatUrl(rest, new URLSearchParams(location.search));
			save("replaceState", history.state, search);
		}
	};

	const settle = () => {
		if (schedule.value === null) return;
		settled = true;
		const id = selectedId.value;
		const named = parseUrl(location.search).day;
		const wanted = named ?? leftOutDay;
		const index = dayToOpen(wanted, schedule.value.days, now.value);
		if (index !== day.value) selectDay(index);
		if (id === null) return;
		linkedId = id;
		dayWithoutLink = index === named ? null : index;
		followLink();
	};

	const read = () => {
		const address = parseUrl(location.search);
		linkedId = null;
		if (address.view !== null && address.view !== view.value) {
			setView(address.view);
		}
		setSearch(address.text);
		selectedId.value = address.session;
		if (layer() === "filters") openFilters();
		else closeFilters();
		settle();
	};

	// The day to compare with the day shown, for the session that is open.
	const dayOfOpenSession = () => {
		const session = find(selectedId.value);
		if (session === undefined || session.day === day.value) {
			runningId = null;
			return session?.day;
		}
		if (daySessions.value.includes(session)) runningId = session.id;
		// Stays as it is when the session ends, because a link that names this day would not find the session there.
		else if (day.value !== leftOutDay) runningId = null;
		return runningId === session.id ? day.value : session.day;
	};

	const writtenDay = () => {
		if (schedule.value === null) return parseUrl(location.search).day;
		const today = currentDay(schedule.value.days, now.value);
		const written = dayToWrite(
			day.value,
			leftOutDay,
			today,
			dayOfOpenSession(),
		);
		leftOutDay = written === null ? day.value : null;
		return written;
	};

	const write = (typingEnded = false) => {
		clearTimeout(typing);
		const address = parseUrl(location.search);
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
			{ layer: layer(), session: address.session },
			{ filters: filtersOpen.value, session },
		);
		if (travelling) return;
		if (step === "back") {
			travelling = true;
			history.back();
			return;
		} else if (step !== "replace") {
			if (address.text !== searchText.value) {
				// Text still waiting for a pause belongs to this entry too, so that Back does not undo it.
				const typed = { ...address, text: searchText.value };
				const own = formatUrl(typed, new URLSearchParams(location.search));
				save("replaceState", history.state, own);
			}
			save("pushState", { sessions: step }, search);
		} else if (!typingEnded && differsOnlyInText(location.search, search)) {
			typing = setTimeout(() => write(true), TYPING_PAUSE);
		} else if (search !== location.search) {
			save("replaceState", history.state, search);
		}
		lastLayer = layer();
	};

	const closeOverlay = () => {
		const overlay = overlayToClose(lastLayer, {
			fieldsPanel: fieldsPanelOpen.value,
			skipped: skippedOpen.value,
		});
		if (overlay === "fieldsPanel") closeFieldsPanel();
		if (overlay === "skipped") closeSkipped();
		return overlay !== null;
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
		// The desktop layout has no filters dialog, so an open one would only keep its history entry.
		if (layout.value === "desktop") closeFilters();
		if (schedule.value !== null && !settled) untracked(() => batch(settle));
		// Read here, because the link must also be followed when these change.
		selectedId.value;
		fresh.value;
		untracked(() => batch(followLink));
		write();
	});
	page.addEventListener("popstate", () => {
		if (travelling) {
			// After closing through the interface, the entry below takes over what changed meanwhile, such as another day.
			travelling = false;
		} else if (closeOverlay()) {
			// The layer below keeps its entry. Browsers skip entries that a page adds without a tap or a key press, so a new one would make the next Back leave the app.
			travelling = true;
			history.forward();
			return;
		} else {
			batch(read);
		}
		write(true);
	});
}
