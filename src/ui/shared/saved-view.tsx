import { useLayoutEffect, useRef } from "preact/hooks";
import { TYPE_CLASS } from "../../core/colours";
import { otherDayRange, roomLabel } from "../../core/details";
import { TYPE_LABEL } from "../../core/fields";
import { groupJump } from "../../core/jump";
import {
	type Axis,
	keepLabel,
	MANY,
	mostAtOnce,
	overlapAxis,
	overlapGroups,
	savedSummary,
	toUnsave,
	undoLabel,
} from "../../core/overlaps";
import { endOf, formatTime, statusOf } from "../../core/time";
import type { Session } from "../../core/types";
import {
	compareShown,
	compareTarget,
	comparing,
	current,
	day,
	daySessions,
	layout,
	leaveCompare,
	listGroups,
	now,
	openSession,
	query,
	saved,
	savedOverlaps,
	savedSessions,
	savedViewUndo,
	toggleSavedInView,
	undoInView,
	unsaveInView,
} from "../../state/store";
import { Citizen } from "./citizen";
import { revealSessions } from "./empty-state";
import { BackIcon, OverlapIcon } from "./icons";
import { OverlapBar } from "./overlap-bar";
import { StarButton } from "./star-button";

interface Block {
	group: Session[];
	shown: Session[];
	alone: boolean;
}

// Groups come from every saved session of the day, because a search or filter can hide part of one.
const blocksOf = (shown: Session[]): Block[] => {
	const visible = new Set(shown.map((s) => s.id));
	const pool = daySessions.value.filter(
		(s) => saved.value.has(s.id) || visible.has(s.id),
	);
	const blocks: Block[] = [];
	for (const group of overlapGroups(pool)) {
		const rows = group.filter((s) => visible.has(s.id));
		if (!rows.length) continue;
		const alone =
			group.length === 1 && !savedOverlaps.value.has((group[0] as Session).id);
		const last = blocks.at(-1);
		if (alone && last?.alone) last.shown.push(...rows);
		else blocks.push({ group, shown: rows, alone });
	}
	return blocks;
};

interface RowProps {
	session: Session;
	axis: Axis | null;
	short: boolean;
	jump: string | undefined;
}

function Row({ session, axis, short, jump }: RowProps) {
	const onPhone = layout.value === "phone";
	const isSaved = saved.value.has(session.id);
	const overlap = savedOverlaps.value.get(session.id);
	const undo = savedViewUndo.value;
	const undoing = undo?.keep === session.id;
	const lost = short && isSaved ? toUnsave(session, savedSessions.value) : [];
	const label = undoing ? undoLabel(undo.ids.length) : keepLabel(lost.length);
	const isCurrent = session.id === current.value?.id;
	return (
		<article
			class={`saved-view__row ${TYPE_CLASS[session.type]}${isSaved ? "" : " is-unsaved"}${isCurrent ? " is-current" : ""}`}
			data-j={jump}
		>
			<Citizen
				type={session.type}
				size={onPhone ? 34 : 36}
				over={statusOf(session, now.value) === "over"}
				label={TYPE_LABEL[session.type]}
			/>
			<div class="saved-view__text">
				<h4 class="saved-view__title">
					<button
						type="button"
						class="cover"
						data-session={session.id}
						aria-current={isCurrent ? "true" : undefined}
						onClick={() => openSession(session.id)}
					>
						{session.title}
					</button>
				</h4>
				<div class="saved-view__facts">
					<span class="saved-view__times">
						{otherDayRange(session, day.value) ||
							`${formatTime(session.start)} to ${formatTime(endOf(session))}`}
					</span>
					, {roomLabel(session)}
					{session.recorded !== null && (
						<>
							.{" "}
							{session.recorded ? (
								<span class="saved-view__recorded">Recorded</span>
							) : (
								<span
									class={
										short ? "saved-view__unrecorded" : "saved-view__recorded"
									}
								>
									Not recorded
								</span>
							)}
						</>
					)}
				</div>
				<div class="saved-view__actions">
					{overlap && (
						<strong>
							{overlap.share}
							<span class={onPhone && short ? "visually-hidden" : undefined}>
								{" "}
								overlap
							</span>
						</strong>
					)}
					{(undoing || lost.length > 0) && (
						<button
							type="button"
							class="saved-view__keep hoverable"
							aria-label={`${label}: ${session.title}`}
							onClick={() =>
								undoing
									? undoInView()
									: unsaveInView(
											session.id,
											lost.map((other) => other.id),
										)
							}
						>
							{label}
						</button>
					)}
				</div>
			</div>
			{axis && (
				<div class="saved-view__bar" aria-hidden="true">
					<OverlapBar
						axis={axis}
						session={session}
						parts={overlap?.parts ?? []}
					/>
				</div>
			)}
			<div class="saved-view__star">
				<StarButton session={session} onToggle={toggleSavedInView} />
			</div>
		</article>
	);
}

interface SectionProps {
	block: Block;
	jumps: Map<string, string>;
}

function Section({ block, jumps }: SectionProps) {
	const { group, shown, alone } = block;
	const grouped = group.length > 1 && !alone;
	const axis = grouped ? overlapAxis(group) : null;
	const short = grouped && group.length >= MANY;
	const hidden = grouped ? group.length - shown.length : 0;
	const overlapping = group.filter((s) => savedOverlaps.value.has(s.id));
	const most = mostAtOnce(overlapping);
	const unrecorded = group.filter(
		(s) => saved.value.has(s.id) && s.recorded === false,
	).length;
	const [first] = shown as [Session];
	return (
		<section class="saved-view__group" data-j={jumps.get(first.id)}>
			{alone && <h3 class="saved-view__label">No overlap</h3>}
			{axis && (
				<div class="saved-view__head overlap-block">
					<div class="saved-view__about">
						<h3 class="saved-view__heading" tabIndex={-1}>
							<OverlapIcon />
							{overlapping.length === 0
								? "No overlaps left here"
								: `${overlapping.length} ${overlapping.length === 1 ? "session overlaps" : "sessions overlap"}${most > 2 ? `, up to ${most} at once` : ""}`}
						</h3>
						{short && unrecorded > 0 && (
							<div class="saved-view__missed">
								{unrecorded} {unrecorded === 1 ? "is" : "are"} not recorded
							</div>
						)}
						{hidden > 0 && (
							<div class="saved-view__missed">
								{hidden} hidden by the search or filters
							</div>
						)}
					</div>
					<div class="saved-view__hours" aria-hidden="true">
						{axis.ticks.map((tick) => (
							<span key={tick.at} style={{ left: `${tick.at}%` }}>
								{tick.label}
							</span>
						))}
					</div>
				</div>
			)}
			{shown.map((session) => (
				<Row
					key={session.id}
					session={session}
					axis={axis}
					short={short}
					jump={session === first ? undefined : jumps.get(session.id)}
				/>
			))}
		</section>
	);
}

// The jump bar names the list's groups by time, so each name goes to the first row here that belongs to it.
const jumpTargets = (blocks: Block[]): Map<string, string> => {
	const labels = new Map(
		listGroups.value.flatMap((group) =>
			group.sessions.map((s) => [s.id, groupJump(group)] as const),
		),
	);
	const targets = new Map<string, string>();
	const seen = new Set<string>();
	for (const s of blocks.flatMap((block) => block.shown)) {
		const label = labels.get(s.id);
		if (label && !seen.has(label)) {
			targets.set(s.id, label);
			seen.add(label);
		}
	}
	return targets;
};

export function SavedView() {
	const view = useRef<HTMLDivElement>(null);
	const target = compareTarget.value;
	const shown = query.value.visible;
	const blocks = blocksOf(shown);
	const jumps = jumpTargets(blocks);

	useLayoutEffect(() => {
		if (target === null) return;
		const button = view.current?.querySelector<HTMLElement>(
			`[data-session="${CSS.escape(target)}"]`,
		);
		const place =
			button
				?.closest("section")
				?.querySelector<HTMLElement>(".saved-view__heading") ?? button;
		place?.scrollIntoView({ block: "start" });
		place?.focus({ preventScroll: true });
		compareShown();
	}, [target]);

	return (
		<div
			ref={view}
			class={`saved-view${layout.value === "phone" ? " is-phone" : ""}`}
		>
			{comparing.value && (
				<div class="saved-view__back">
					<button
						type="button"
						class="hoverable"
						onClick={({ currentTarget }) =>
							revealSessions(currentTarget, leaveCompare)
						}
					>
						<BackIcon />
						Back to the list
					</button>
				</div>
			)}
			{shown.length > 0 && (
				<div class="saved-view__top">
					<h2 class="saved-view__name display">Saved</h2>
					<span class="saved-view__summary">
						{savedSummary(
							daySessions.value.filter((s) => saved.value.has(s.id)),
						)}
					</span>
				</div>
			)}
			{blocks.map((block) => (
				<Section
					key={(block.shown[0] as Session).id}
					block={block}
					jumps={jumps}
				/>
			))}
		</div>
	);
}
