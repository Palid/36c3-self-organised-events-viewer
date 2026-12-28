import { useId } from "preact/hooks";
import { blockView, planWidth } from "../../core/plan";
import { formatTime, statusOf } from "../../core/time";
import { type Block, nowOffset } from "../../core/timeline";
import {
	current,
	day,
	gridMatches,
	now,
	openSession,
	savedOverlaps,
	timeline,
} from "../../state/store";
import { NoRecordingIcon } from "../shared/icons";
import { OverlapStripes } from "../shared/overlap-warning";
import { StarButton } from "../shared/star-button";

// The sizes in the rules are pixels at this text size, and grow with the visitor's own.
const DEFAULT_TEXT_SIZE = 16;

const inRem = (pixels: number): string => `${pixels / DEFAULT_TEXT_SIZE}rem`;

// The box with the current time lies over the label of a mark this close to it.
const isUnderNow = (markTop: number, nowTop: number): boolean =>
	nowTop > markTop - 6 && nowTop < markTop + 31;

function showWholeBlock({ target }: FocusEvent) {
	// Moving the grid under a pressed pointer would lose the click.
	if (!(target instanceof Element) || target.matches(":active")) return;
	const block = target.closest("article");
	// A block taller than the grid cannot be fully in view, so the title or star that has the focus comes last.
	for (const element of [block, target.firstElementChild]) {
		element?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}
}

interface PlanBlockProps {
	block: Block;
	roomId: string;
	dimmed: boolean;
	selected: boolean;
}

function PlanBlock({ block, roomId, dimmed, selected }: PlanBlockProps) {
	const id = useId();
	const { session } = block;
	const overlap = savedOverlaps.value.get(session.id);
	const look = blockView(
		block,
		now.value,
		{
			dimmed,
			selected,
			overlapping: Boolean(overlap),
		},
		day.value,
	);
	const finished = statusOf(session, now.value) === "over" ? "Finished" : "";
	const status = dimmed ? "Does not match your search or filters" : finished;
	const words = `${id}-head ${id}-status${overlap ? ` ${id}-overlap` : ""} ${roomId}`;
	const overlapLine = overlap && (
		<span id={`${id}-overlap`} class="plan-block__overlap">
			{overlap.share} overlap
		</span>
	);
	return (
		<article
			class={look.className}
			style={{
				...look.style,
				top: inRem(Number.parseFloat(look.style.top)),
				height: inRem(Number.parseFloat(look.style.height)),
			}}
			aria-labelledby={`${id}-title ${words}`}
		>
			<div class="plan-block__body">
				{overlap && <OverlapStripes parts={overlap.parts} />}
				<div class="plan-block__head">
					<span
						id={`${id}-head`}
						class={look.overlapInHead ? "visually-hidden" : "plan-block__when"}
					>
						{look.head}
					</span>
					{look.overlapInHead && overlapLine}
					<span id={`${id}-status`} class="visually-hidden">
						{status}
					</span>
					{session.recorded === false && (
						<span
							class="plan-block__unrecorded"
							role="img"
							aria-label="Not recorded"
							title="Not recorded"
						>
							<NoRecordingIcon />
						</span>
					)}
					<StarButton session={session} hoverable={false} />
				</div>
				<h3 class="plan-block__title">
					<button
						type="button"
						id={`${id}-title`}
						class="cover"
						data-session={session.id}
						title={session.title}
						aria-current={selected ? "true" : undefined}
						aria-describedby={words}
						onClick={() => openSession(session.id)}
					>
						<span class={`clamp-${look.lines}`}>{session.title}</span>
					</button>
				</h3>
				{look.showSpeakers && (
					<div class="plan-block__speakers">{session.speakers.join(", ")}</div>
				)}
				{look.showTrack && <div class="plan-block__track">{session.track}</div>}
				{!look.overlapInHead && overlapLine}
			</div>
		</article>
	);
}

export function PlanGrid() {
	const id = useId();
	const { rooms, marks, height } = timeline.value;
	if (!height) return null;
	const matches = new Set(gridMatches.value);
	const selectedId = current.value?.id;
	const nowTop = nowOffset(timeline.value, now.value);
	const showsNow = nowTop >= 0 && nowTop <= height;
	return (
		<div class="plan-grid" style={{ minWidth: inRem(planWidth(rooms.length)) }}>
			<div class="plan-grid__rooms">
				{rooms.map(({ room }, index) => (
					<div key={room} class="plan-grid__room">
						<h2
							id={`${id}-${index}`}
							class="plan-grid__name display"
							title={room}
						>
							<span>{room}</span>
						</h2>
					</div>
				))}
			</div>
			<div
				class="plan-grid__hours"
				style={{ height: inRem(height) }}
				onFocusIn={showWholeBlock}
			>
				{marks.map((mark) => (
					<div
						key={mark.top}
						class={`plan-grid__mark${mark.full ? " is-full" : ""}`}
						data-j={mark.full ? mark.label : undefined}
						style={{ top: inRem(mark.top) }}
					>
						<span
							class={
								showsNow && isUnderNow(mark.top, nowTop)
									? "visually-hidden"
									: undefined
							}
						>
							{mark.label}
						</span>
					</div>
				))}
				{showsNow && (
					<div class="plan-grid__now" data-now style={{ top: inRem(nowTop) }}>
						<span>{formatTime(now.value)}</span>
					</div>
				)}
				{rooms.map(({ room, blocks }, index) => (
					<section
						key={room}
						class="plan-grid__column"
						aria-labelledby={`${id}-${index}`}
					>
						{blocks.map((block) => (
							<PlanBlock
								key={block.session.id}
								block={block}
								roomId={`${id}-${index}`}
								dimmed={!matches.has(block.session)}
								selected={block.session.id === selectedId}
							/>
						))}
					</section>
				))}
			</div>
		</div>
	);
}
