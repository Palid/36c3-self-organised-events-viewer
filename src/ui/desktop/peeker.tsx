import { useEffect, useState } from "preact/hooks";

const AWAY_FOR = 6_000;

// The figure at the foot of the sidebar. A click knocks him over, and he comes back after a while. A joke for the pointer alone: there is nothing in it to read or to reach by keyboard.
export function Peeker() {
	const [hit, setHit] = useState(false);

	useEffect(() => {
		if (!hit) return;
		const timer = setTimeout(() => setHit(false), AWAY_FOR);
		return () => clearTimeout(timer);
	}, [hit]);

	return (
		<div
			class={`peeker${hit ? " is-hit" : ""}`}
			aria-hidden="true"
			onClick={() => setHit(true)}
		/>
	);
}
