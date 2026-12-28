import type { EmptyState as Message } from "../../core/messages";
import { applyFix, emptyScreen, showsGrid, timeline } from "../../state/store";
import { focusList } from "./list-focus";

// A button that goes away with its message would drop focus to the page.
export function moveFocusOn(
	button: HTMLElement,
	list: HTMLElement,
	findSession: () => HTMLElement | null | undefined,
	options?: FocusOptions,
): void {
	requestAnimationFrame(() => {
		if (document.activeElement !== document.body) return;
		// Safari does not focus a button that is tapped or clicked, so one that stays needs it too.
		const target = button.isConnected ? button : findSession();
		if (target) target.focus(options);
		else focusList(list, options);
	});
}

export async function revealSessions(
	button: HTMLElement,
	reveal: () => void | Promise<void>,
): Promise<void> {
	const list = document.querySelector<HTMLElement>(
		".desktop-shell__list, .phone-shell__list",
	) as HTMLElement;
	const sessions = () => [...list.querySelectorAll<HTMLElement>(".cover")];
	const matching = () =>
		sessions().filter((session) => !session.closest(".is-dim"));
	const before = sessions();
	const matchingBefore = matching();
	await reveal();
	// The Fahrplan grid keeps its blocks and only fills in the outlines that match now.
	moveFocusOn(
		button,
		list,
		() =>
			sessions().find((session) => !before.includes(session)) ??
			matching().find((session) => !matchingBefore.includes(session)),
	);
}

// The grid stays on screen as outlines, so its message goes above it instead of taking its place.
const isAboveGrid = () => showsGrid.value && timeline.value.height > 0;

export const emptyAnnouncement = (): string | undefined => {
	const state = emptyScreen.value;
	return isAboveGrid() ? state?.text : state?.head;
};

function FixButton({ state, look }: { state: Message; look: string }) {
	return (
		<button
			type="button"
			class={look}
			onClick={({ currentTarget }) =>
				revealSessions(currentTarget, () => applyFix(state.fix))
			}
		>
			{state.action}
		</button>
	);
}

export function EmptyState() {
	const state = emptyScreen.value;
	if (state === null || isAboveGrid()) return null;
	return (
		<div class="empty-state">
			<h2 class="empty-state__head display">{state.head}</h2>
			<p class="empty-state__text">{state.text}</p>
			<FixButton state={state} look="empty-state__button" />
		</div>
	);
}

export function GridNotice() {
	const state = emptyScreen.value;
	if (state === null || !isAboveGrid()) return null;
	return (
		<div class="hidden-banner">
			<span>{state.text}</span>
			<FixButton state={state} look="hidden-banner__button hoverable" />
		</div>
	);
}
