import { progressOf } from "../../core/time";
import type { Session } from "../../core/types";
import { now } from "../../state/store";

export function ProgressPie({ session }: { session: Session }) {
	const percent = Math.round(progressOf(session, now.value) * 100);
	return (
		<span
			class="progress-pie"
			style={{ "--pct": `${percent}%` }}
			aria-hidden="true"
		/>
	);
}
