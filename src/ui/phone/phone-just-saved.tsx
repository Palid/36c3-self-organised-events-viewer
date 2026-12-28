import { useLayoutEffect, useRef } from "preact/hooks";
import { justSavedHeading, MANY } from "../../core/overlaps";
import {
	compareSaved,
	dismissJustSaved,
	justSavedOverlap,
	toggleSaved,
} from "../../state/store";
import { CloseIcon, OverlapIcon } from "../shared/icons";
import { JustSavedRows } from "../shared/just-saved-rows";
import { returnFocus, useModal } from "../shared/use-modal";

// The line goes away with its button, so focus moves to the star that brought it up.
function focusStar(id: string): void {
	returnFocus(
		document
			.querySelector(`[data-session="${CSS.escape(id)}"]`)
			?.closest("article")
			?.querySelector<HTMLElement>(".star-button") ?? null,
	);
}

export function PhoneJustSaved() {
	const current = justSavedOverlap.value;
	const count = current?.overlap.others.length ?? 0;
	const sheet = current && count < MANY ? current : null;
	const open = sheet !== null;
	const ref = useModal(open, dismissJustSaved);
	const keep = useRef<HTMLButtonElement>(null);

	// After useModal's own effect, which opens the dialog.
	useLayoutEffect(() => {
		if (open) keep.current?.focus();
	}, [open]);

	return (
		<>
			{current && count >= MANY && (
				<div class="phone-just-saved-line overlap-block">
					<OverlapIcon />
					<strong>
						Overlaps {count} {count === 1 ? "other" : "others"}
					</strong>
					<button
						type="button"
						class="phone-just-saved-line__compare hoverable"
						onClick={() => compareSaved(current.session.id)}
					>
						Compare
					</button>
					<button
						type="button"
						class="phone-just-saved-line__close hoverable"
						aria-label="Close"
						onClick={() => {
							focusStar(current.session.id);
							dismissJustSaved();
						}}
					>
						<CloseIcon />
					</button>
				</div>
			)}
			<dialog
				class="phone-just-saved overlap-block"
				aria-labelledby="just-saved-heading"
				ref={ref}
			>
				{sheet && (
					<div class="phone-just-saved__sheet">
						<h2 class="phone-just-saved__heading" id="just-saved-heading">
							<OverlapIcon />
							{justSavedHeading(count)}
						</h2>
						<p class="phone-just-saved__title">{sheet.session.title}</p>
						<JustSavedRows session={sheet.session} overlap={sheet.overlap} />
						<div class="phone-just-saved__buttons">
							<button
								type="button"
								class="phone-just-saved__keep"
								ref={keep}
								onClick={dismissJustSaved}
							>
								Keep all
							</button>
							<button
								type="button"
								class="phone-just-saved__drop hoverable"
								onClick={() => toggleSaved(sheet.session.id)}
							>
								Don’t save
							</button>
						</div>
					</div>
				)}
			</dialog>
		</>
	);
}
