import { now } from "./store";

const TICK = 30_000;

export function startClock(): void {
	const tick = () => {
		now.value = new Date();
	};
	setInterval(tick, TICK);
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") tick();
	});
}
