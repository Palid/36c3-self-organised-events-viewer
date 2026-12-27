export function observeSize(
	element: Element,
	onResize: () => void,
): () => void {
	let frame = 0;
	// A layout change inside the callback can make the browser report a "ResizeObserver loop" error, so the work waits for the next frame.
	const observer = new ResizeObserver(() => {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(onResize);
	});
	onResize();
	observer.observe(element);
	return () => {
		observer.disconnect();
		cancelAnimationFrame(frame);
	};
}
