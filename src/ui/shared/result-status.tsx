import { useSignal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { footerParts } from "../../core/messages";
import { savedNotice } from "../../core/overlaps";
import {
	countIsNews,
	dataStatus,
	newClash,
	now,
	shownCount,
} from "../../state/store";
import { emptyAnnouncement } from "./empty-state";

const ANNOUNCE_AFTER = 500;

// A status that appears later, in a dialog, does not repeat what was already said.
function useNewClash() {
	const [before] = useState(() => newClash.peek());
	const clash = newClash.value;
	return clash === before ? null : clash;
}

// The text from before the dialog opened is not news. A later return to it is.
function useSinceFirstChange(text: string) {
	const [first] = useState(text);
	const changed = useRef(false);
	changed.current ||= text !== first;
	return changed.current ? text : "";
}

function Announcement({
	text,
	about,
}: {
	text: string;
	about: string | undefined;
}) {
	const announced = useSignal({ text: "", about });

	useEffect(() => {
		const timer = setTimeout(() => {
			announced.value = { text, about };
		}, ANNOUNCE_AFTER);
		return () => clearTimeout(timer);
	}, [text, about, announced]);

	// A new element makes screen readers say the same words again about another session.
	return <span key={announced.value.about}>{announced.value.text}</span>;
}

export function ResultStatus({
	onlyChanges = false,
}: {
	onlyChanges?: boolean;
}) {
	const { count } = footerParts(shownCount.value, null, now.value, false, 0);
	const clash = useNewClash();
	const text =
		dataStatus.value.phase === "ready" && countIsNews.value
			? (emptyAnnouncement() ?? count)
			: "";
	const changedText = useSinceFirstChange(text);

	return (
		<div class="result-status visually-hidden" role="status">
			<Announcement
				text={
					clash ? savedNotice(clash.count) : onlyChanges ? changedText : text
				}
				about={clash?.id}
			/>
		</div>
	);
}

// The status of the page is silent while a dialog is open.
export function SaveStatus() {
	const clash = useNewClash();
	return (
		<div class="save-status visually-hidden" role="status">
			<Announcement
				text={clash ? savedNotice(clash.count) : ""}
				about={clash?.id}
			/>
		</div>
	);
}
