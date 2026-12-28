import type { TargetedMouseEvent } from "preact";
import { TYPE_CLASS } from "../../core/colours";
import { hubLabel, otherDayRange, roomLabel } from "../../core/details";
import { fieldByKey, TYPE_LABEL } from "../../core/fields";
import { groupJump } from "../../core/jump";
import { cardLine } from "../../core/query";
import { statusOf, whenLabel } from "../../core/time";
import type { Session, Status } from "../../core/types";
import {
	current,
	day,
	expandNow,
	justSavedOverlap,
	listGroups,
	now,
	openSession,
	savedOnly,
	savedOverlaps,
	toggleSavedInList,
} from "../../state/store";
import { Citizen } from "../shared/citizen";
import { ArrowIcon, ChevronIcon } from "../shared/icons";
import { OverlapLine } from "../shared/overlap-warning";
import { ProgressPie } from "../shared/progress-pie";
import { SavedView } from "../shared/saved-view";
import { StarButton } from "../shared/star-button";
import { SavedStrip } from "./saved-strip";

interface RowProps {
	session: Session;
	status: Status;
	when: string;
	selected: boolean;
}

function Row({ session, status, when, selected }: RowProps) {
	const room = roomLabel(session);
	const line = cardLine(session);
	const range = otherDayRange(session, day.value);
	const overlap = savedOverlaps.value.get(session.id);
	const justSaved = justSavedOverlap.value;
	return (
		<article
			class={`list-view__row hoverable${selected ? ` plane ${TYPE_CLASS[session.type]}` : ""}`}
		>
			<Citizen
				type={session.type}
				size={36}
				over={status === "over"}
				label={TYPE_LABEL[session.type]}
			/>
			<div class="list-view__main">
				<h3 class="list-view__title">
					<button
						type="button"
						class="cover"
						data-session={session.id}
						aria-current={selected ? "true" : undefined}
						onClick={() => openSession(session.id)}
					>
						{session.title}
					</button>
				</h3>
				{range !== "" && (
					<div class="list-view__line">
						<span class="list-view__about">{range}</span>
					</div>
				)}
				{line && (
					<div class="list-view__line">
						<span class="list-view__about">{line}</span>
					</div>
				)}
				{overlap && <OverlapLine overlap={overlap} />}
			</div>
			<div class="list-view__meta">
				<div class="list-view__room" title={room}>
					<span class="list-view__place">{room}</span>
				</div>
				<div class="list-view__when">
					{status === "live" && <ProgressPie session={session} />}
					<span>{when}</span>
					<span class="list-view__languages">
						{fieldByKey("language").cell(session)}
					</span>
				</div>
			</div>
			<StarButton session={session} onToggle={toggleSavedInList} />
			{session.url && (
				<a
					class="list-view__hub hoverable"
					href={session.url}
					target="_blank"
					rel="noopener"
					aria-label={hubLabel(session.title)}
				>
					<ArrowIcon />
				</a>
			)}
			{justSaved?.session.id === session.id && <SavedStrip {...justSaved} />}
		</article>
	);
}

// The button goes away, so focus moves on to the first session it revealed.
function showMore({ currentTarget }: TargetedMouseEvent<HTMLButtonElement>) {
	const lastShown = currentTarget.previousElementSibling;
	expandNow();
	requestAnimationFrame(() => {
		lastShown?.nextElementSibling
			?.querySelector("button")
			?.focus({ preventScroll: true });
	});
}

export function ListView() {
	const time = now.value;
	const selectedId = current.value?.id;
	if (savedOnly.value) return <SavedView />;
	return (
		<>
			{listGroups.value.map((group) => (
				<section
					key={group.id}
					class="list-view__group"
					data-j={groupJump(group)}
				>
					<div class="list-view__heading">
						<h2 class="list-view__name display">{group.heading}</h2>
						<span class="list-view__note">{group.note}</span>
					</div>
					{group.sessions.map((session) => (
						<Row
							key={session.id}
							session={session}
							status={statusOf(session, time)}
							when={whenLabel(session, time)}
							selected={session.id === selectedId}
						/>
					))}
					{group.more > 0 && (
						<button
							type="button"
							class="list-view__more hoverable"
							onClick={showMore}
						>
							Show {group.more} more on now
							<ChevronIcon />
						</button>
					)}
				</section>
			))}
		</>
	);
}
