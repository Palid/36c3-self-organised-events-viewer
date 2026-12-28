import {
	describeOverlap,
	keepLabel,
	MANY,
	otherTimes,
	overlapAxis,
	overlapHeading,
	overlapParts,
	recordingNote,
	shortOverlap,
	toUnsave,
	undoLabel,
} from "../../core/overlaps";
import type { Session } from "../../core/types";
import {
	detailsUndo,
	saved,
	savedSessions,
	toggleSavedInDetails,
	undoInDetails,
	unsaveInDetails,
} from "../../state/store";
import { OverlapIcon } from "./icons";
import { OverlapBar } from "./overlap-bar";

interface OverlapDetailsProps {
	session: Session;
	others: Session[];
	onOpen: (id: string) => void;
}

export function OverlapDetails({
	session,
	others,
	onOpen,
}: OverlapDetailsProps) {
	const isSaved = saved.value.has(session.id);
	const savedOthers = others.filter((other) => saved.value.has(other.id));
	const short = others.length >= MANY;
	const axis = overlapAxis([session, ...others]);
	const undo = detailsUndo.value;
	const lost = toUnsave(session, savedSessions.value);

	return (
		<section
			class={`overlap-details overlap-block${short ? " is-short" : ""}`}
			aria-label="Overlaps"
		>
			<h3 class="overlap-details__heading">
				<OverlapIcon />
				{overlapHeading(savedOthers.length, isSaved)}
			</h3>
			<div class="overlap-details__own">This session</div>
			<OverlapBar
				axis={axis}
				session={session}
				parts={overlapParts(session, savedOthers).parts}
			/>
			<div class="overlap-details__hours" aria-hidden="true">
				{axis.ticks.map((tick) => (
					<span key={tick.at} style={{ left: `${tick.at}%` }}>
						{tick.label}
					</span>
				))}
			</div>
			<div class="overlap-details__rows">
				{others.map((other) => {
					const kept = !saved.value.has(other.id);
					const word = kept ? "Save again" : "Unsave";
					const bar = (
						<OverlapBar
							axis={axis}
							session={other}
							parts={kept ? [] : overlapParts(other, [session]).parts}
							pale
						/>
					);
					const line = shortOverlap(session, other);
					const times = otherTimes(session, other);
					return (
						<div
							class={`overlap-details__row${kept ? " is-unsaved" : ""}`}
							key={other.id}
						>
							<div class="overlap-details__line">
								<button
									type="button"
									class="overlap-details__title hoverable"
									title={short ? other.title : undefined}
									onClick={() => onOpen(other.id)}
								>
									{other.title}
								</button>
								<button
									type="button"
									class="overlap-details__swap hoverable"
									aria-label={`${word}: ${other.title}`}
									onClick={() => toggleSavedInDetails(other.id)}
								>
									{word}
								</button>
							</div>
							<div class="overlap-details__rest">
								{times && <div class="overlap-details__times">{times}</div>}
								{short ? (
									<>
										<div class="overlap-details__short">
											{line.text}
											{line.notRecorded && (
												<>
													, <strong>not recorded</strong>
												</>
											)}
										</div>
										{bar}
									</>
								) : (
									<>
										{bar}
										<p class="overlap-details__sentence">
											{describeOverlap(session, other)}{" "}
											<span class="overlap-details__recording">
												{recordingNote(other)}
											</span>
										</p>
									</>
								)}
							</div>
						</div>
					);
				})}
			</div>
			{short && isSaved && (undo.length > 0 || lost.length > 0) && (
				<button
					type="button"
					class="overlap-details__keep hoverable"
					onClick={() =>
						undo.length > 0
							? undoInDetails()
							: unsaveInDetails(lost.map((other) => other.id))
					}
				>
					{undo.length > 0 ? undoLabel(undo.length) : keepLabel(lost.length)}
				</button>
			)}
		</section>
	);
}
