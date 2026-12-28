import { useLayoutEffect, useRef } from "preact/hooks";
import { TYPE_CLASS } from "../../core/colours";
import { otherDayRange, roomLabel } from "../../core/details";
import { TYPE_LABEL } from "../../core/fields";
import { groupJump } from "../../core/jump";
import { statusOf, whenLabel } from "../../core/time";
import type { Session } from "../../core/types";
import {
	day,
	expandNow,
	listGroups,
	now,
	nowExpanded,
	openSession,
	savedOnly,
	savedOverlaps,
	toggleSavedInList,
} from "../../state/store";
import { Citizen } from "../shared/citizen";
import { ChevronIcon } from "../shared/icons";
import { OverlapLine } from "../shared/overlap-warning";
import { ProgressPie } from "../shared/progress-pie";
import { SavedView } from "../shared/saved-view";
import { StarButton } from "../shared/star-button";

function Row({ session, time }: { session: Session; time: Date }) {
	const status = statusOf(session, time);
	const range = otherDayRange(session, day.value);
	const overlap = savedOverlaps.value.get(session.id);
	return (
		<article class={`phone-list__row hoverable ${TYPE_CLASS[session.type]}`}>
			<Citizen
				type={session.type}
				size={34}
				over={status === "over"}
				label={TYPE_LABEL[session.type]}
			/>
			<div class="phone-list__text">
				<h3 class="phone-list__title">
					<button
						type="button"
						class="cover"
						data-session={session.id}
						onClick={() => openSession(session.id)}
					>
						{session.title}
					</button>
				</h3>
				{range !== "" && <div class="phone-list__note">{range}</div>}
				<div class="phone-list__room">{roomLabel(session)}</div>
				<div class="phone-list__meta">
					{status === "live" && <ProgressPie session={session} />}
					<span class="phone-list__when">{whenLabel(session, time)}</span>
					<span>
						{session.languages.map((code) => code.toUpperCase()).join(" ")}
					</span>
				</div>
				{overlap && <OverlapLine overlap={overlap} />}
			</div>
			<div class="phone-list__star">
				<StarButton session={session} onToggle={toggleSavedInList} />
			</div>
		</article>
	);
}

export function PhoneList() {
	const time = now.value;
	const list = useRef<HTMLDivElement>(null);
	const shownBefore = useRef(0);
	const expanded = nowExpanded.value;

	// The button that shows the rest disappears, which would drop keyboard focus to the page.
	useLayoutEffect(() => {
		if (expanded && shownBefore.current > 0) {
			list.current
				?.querySelectorAll<HTMLElement>(".phone-list__title button")
				[shownBefore.current]?.focus();
		}
		shownBefore.current = 0;
	}, [expanded]);

	if (savedOnly.value) return <SavedView />;

	return (
		<div ref={list} class="phone-list">
			{listGroups.value.map((group) => (
				<section key={group.id} data-j={groupJump(group)}>
					<div class="phone-list__head">
						<h2 class="phone-list__heading display">{group.heading}</h2>
						<span class="phone-list__note">{group.note}</span>
					</div>
					{group.sessions.map((session) => (
						<Row key={session.id} session={session} time={time} />
					))}
					{group.more > 0 && (
						<button
							type="button"
							class="phone-list__more"
							onClick={() => {
								shownBefore.current = group.sessions.length;
								expandNow();
							}}
						>
							Show {group.more} more on now
							<ChevronIcon />
						</button>
					)}
				</section>
			))}
		</div>
	);
}
