import { saveLabel, saveWord } from "../../core/details";
import type { Session } from "../../core/types";
import { layout, saved, toggleSaved } from "../../state/store";
import { StarIcon } from "./icons";

interface StarButtonProps {
	session: Session;
	withWord?: boolean;
	hoverable?: boolean;
	onToggle?: (id: string) => void;
}

// While only saved sessions are shown, the star goes away with its row, so focus moves on to the nearest row left.
function toggle(
	star: HTMLButtonElement,
	id: string,
	onToggle: (id: string) => void,
) {
	const stars = [
		...document.querySelectorAll<HTMLElement>(".star-button:not(.is-worded)"),
	];
	const index = stars.indexOf(star);
	onToggle(id);
	requestAnimationFrame(() => {
		if (star.isConnected) return;
		[
			stars[index + 1],
			stars[index - 1],
			document.querySelector<HTMLElement>(
				".toolbar__saved, .phone-header__saved",
			),
		]
			.find((element) => element?.isConnected)
			?.focus();
	});
}

export function StarButton({
	session,
	withWord = false,
	hoverable = withWord || layout.value === "desktop",
	onToggle = toggleSaved,
}: StarButtonProps) {
	const isSaved = saved.value.has(session.id);
	return (
		<button
			type="button"
			class={`star-button${hoverable ? " hoverable" : ""}${withWord ? " is-worded" : ""}`}
			aria-pressed={withWord ? undefined : isSaved}
			aria-label={withWord ? undefined : saveLabel(session.title)}
			onClick={({ currentTarget }) =>
				toggle(currentTarget, session.id, onToggle)
			}
		>
			<StarIcon filled={isSaved} />
			{withWord && saveWord(isSaved)}
		</button>
	);
}
