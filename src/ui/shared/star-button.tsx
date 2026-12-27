import { saveLabel, saveWord } from "../../core/details";
import type { Session } from "../../core/types";
import { saved, toggleSaved } from "../../state/store";
import { StarIcon } from "./icons";

interface StarButtonProps {
	session: Session;
	withWord?: boolean;
}

export function StarButton({ session, withWord = false }: StarButtonProps) {
	const isSaved = saved.value.has(session.id);
	return (
		<button
			type="button"
			class={`star-button hoverable${withWord ? " is-worded" : ""}`}
			aria-pressed={isSaved}
			aria-label={saveLabel(isSaved, session.title)}
			onClick={() => toggleSaved(session.id)}
		>
			<StarIcon filled={isSaved} />
			{withWord && saveWord(isSaved)}
		</button>
	);
}
