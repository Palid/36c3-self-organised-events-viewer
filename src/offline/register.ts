export function registerOffline(): void {
	if (!("serviceWorker" in navigator)) return;
	window.addEventListener("load", () => {
		navigator.serviceWorker.register("/sw.js").catch(() => {
			// The app works without the worker, and the next load tries again.
		});
	});
}
