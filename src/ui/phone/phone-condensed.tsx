import { TYPE_CLASS } from "../../core/colours";
import { roomLabel, saveWord, startLabel } from "../../core/details";
import { TYPE_LABEL } from "../../core/fields";
import { rowJumps } from "../../core/jump";
import { startRepeats } from "../../core/table";
import { statusOf, whenLabel } from "../../core/time";
import {
	activeSort,
	day,
	now,
	openSession,
	saved,
	savedOverlaps,
	tableGroups,
} from "../../state/store";
import { Citizen } from "../shared/citizen";
import { OverlapIcon, StarIcon } from "../shared/icons";

export function PhoneCondensed() {
	const time = now.value;
	const sort = activeSort.value;
	const groups = tableGroups.value;
	const jumps = rowJumps(groups, time, sort);
	return (
		<div class="phone-condensed">
			{groups.map((group) => (
				<section key={group.id}>
					<h2 class="phone-condensed__heading display">{group.heading}</h2>
					{group.sessions.map((session, index) => {
						const overlap = savedOverlaps.value.get(session.id);
						return (
							<article
								key={session.id}
								class={`phone-condensed__row hoverable ${TYPE_CLASS[session.type]}`}
								data-j={jumps.get(session.id)}
							>
								<span
									class={
										startRepeats(group.sessions, index, sort)
											? "start-time is-repeat"
											: "start-time"
									}
								>
									{startLabel(session, day.value)}
								</span>
								<Citizen
									type={session.type}
									size={22}
									over={statusOf(session, time) === "over"}
									label={TYPE_LABEL[session.type]}
								/>
								<div class="phone-condensed__text">
									<h3 class="phone-condensed__title">
										<button
											type="button"
											class="cover"
											data-session={session.id}
											onClick={() => openSession(session.id)}
										>
											{session.title}
										</button>
									</h3>
									<div class="phone-condensed__meta">
										<span class="phone-condensed__room">
											{roomLabel(session)}
										</span>
										{overlap ? (
											<span class="phone-condensed__overlap">
												<OverlapIcon />
												{overlap.share}
												<span class="visually-hidden"> overpap</span>
											</span>
										) : (
											<span>{whenLabel(session, time)}</span>
										)}
									</div>
								</div>
								{saved.value.has(session.id) && (
									<span class="phone-condensed__saved">
										<StarIcon filled />
										<span class="visually-hidden">{saveWord(true)}</span>
									</span>
								)}
							</article>
						);
					})}
				</section>
			))}
		</div>
	);
}
