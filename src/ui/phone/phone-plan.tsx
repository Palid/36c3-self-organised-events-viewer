import { colourClass } from "../../core/colours";
import { roomLabel, startLabel } from "../../core/details";
import { rowJumps } from "../../core/jump";
import { BY_TIME } from "../../core/query";
import { whenLabel } from "../../core/time";
import type { Session } from "../../core/types";
import {
	day,
	now,
	openSession,
	planCardGroups,
	savedOverlaps,
	toggleSavedInList,
} from "../../state/store";
import { NoRecordingIcon } from "../shared/icons";
import { OverlapLine, OverlapStripes } from "../shared/overlap-warning";
import { StarButton } from "../shared/star-button";

function Card({
	session,
	time,
	jump,
}: {
	session: Session;
	time: Date;
	jump: string | undefined;
}) {
	const overlap = savedOverlaps.value.get(session.id);
	return (
		<article
			class={`phone-plan__card ${colourClass(session, true)}${overlap ? " is-overlapping" : ""}`}
			data-j={jump}
		>
			<div class="phone-plan__time">
				{overlap && <OverlapStripes parts={overlap.parts} />}
				<strong class="phone-plan__start">
					{startLabel(session, day.value)}
				</strong>
				<span class="phone-plan__when">{whenLabel(session, time)}</span>
				{session.recorded === false && (
					<span
						class="phone-plan__unrecorded"
						role="img"
						aria-label="Not recorded"
					>
						<NoRecordingIcon />
					</span>
				)}
			</div>
			<div class="phone-plan__body">
				<h3 class="phone-plan__title">
					<button
						type="button"
						class="cover"
						data-session={session.id}
						onClick={() => openSession(session.id)}
					>
						{session.title}
					</button>
				</h3>
				<div class="phone-plan__star">
					<StarButton session={session} onToggle={toggleSavedInList} />
				</div>
				<div class="phone-plan__people">{session.speakers.join(", ")}</div>
				<div class="phone-plan__meta">
					<span class="phone-plan__track">{session.track}</span>
					<strong class="phone-plan__room">{roomLabel(session)}</strong>
				</div>
				{overlap && <OverlapLine overlap={overlap} />}
			</div>
		</article>
	);
}

export function PhonePlan() {
	const time = now.value;
	const groups = planCardGroups.value;
	const jumps = rowJumps(groups, time, BY_TIME);
	return (
		<div class="phone-plan">
			{groups.map((group) => (
				<section key={group.id}>
					<h2 class="phone-plan__heading display">{group.heading}</h2>
					{group.sessions.map((session) => (
						<Card
							key={session.id}
							session={session}
							time={time}
							jump={jumps.get(session.id)}
						/>
					))}
				</section>
			))}
		</div>
	);
}
