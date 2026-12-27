import { useLayoutEffect, useRef } from "preact/hooks";
import {
	facts,
	hubLabel,
	languagesLabel,
	nextRows,
	overlapRows,
	roomLabel,
	stateLabel,
	timeRange,
	titleIsLong,
	typeName,
} from "../../core/details";
import { textsOf } from "../../core/texts";
import { endsOnLaterDay, formatLength, statusOf } from "../../core/time";
import type { Session } from "../../core/types";
import {
	available,
	day,
	now,
	openSession,
	savedSessions,
	sessions,
} from "../../state/store";
import { Citizen } from "./citizen";
import { Disclosure } from "./disclosure";
import { ArrowIcon, OverlapIcon } from "./icons";
import { Markdown } from "./markdown";

interface DetailsBodyProps {
	session: Session;
	variant: "pane" | "screen";
}

function SessionText({ text }: { text: string }) {
	return (
		<div class="details-body__description">
			<Markdown text={text} />
		</div>
	);
}

export function DetailsBody({ session, variant }: DetailsBodyProps) {
	const title = useRef<HTMLHeadingElement>(null);
	const openedFromRow = useRef(false);

	// The row that opened the session may be gone, and the focus with it.
	useLayoutEffect(() => {
		if (!openedFromRow.current) return;
		openedFromRow.current = false;
		title.current?.focus();
	}, [session.id]);

	const openFromRow = (id: string) => {
		openedFromRow.current = true;
		openSession(id);
	};

	const { from, to } = timeRange(session, day.value);
	const namesDay = session.day !== day.value || endsOnLaterDay(session);
	const { shown, more } = textsOf(session);
	const known = facts(session, available.value);
	const overlaps = overlapRows(session, savedSessions.value);
	const next = nextRows(session, sessions.value);

	return (
		<div class={`details-body is-${variant}`}>
			<div class="details-body__kind">
				<Citizen
					type={session.type}
					size={variant === "pane" ? 92 : 84}
					over={statusOf(session, now.value) === "over"}
				/>
				<div class="details-body__type">
					{typeName(session)}, {formatLength(session.minutes)}
				</div>
			</div>
			<h2
				class={`details-body__title display${titleIsLong(session.title) ? " is-long" : ""}`}
				ref={title}
				tabIndex={-1}
			>
				{session.title}
			</h2>
			{session.subtitle && (
				<p class="details-body__subtitle">{session.subtitle}</p>
			)}
			<div class="details-body__when-where">
				<div>
					<div class={`details-body__time${namesDay ? " is-long" : ""}`}>
						{from} to <span>{to}</span>
					</div>
					<div class="details-body__note">{stateLabel(session, now.value)}</div>
				</div>
				<div>
					<div class="details-body__room">{roomLabel(session)}</div>
					<div class="details-body__note">{languagesLabel(session)}</div>
				</div>
			</div>
			{variant === "pane" && (
				<a
					class="details-body__hub button-main"
					href={session.url}
					target="_blank"
					rel="noopener"
					aria-label={hubLabel(session.title)}
				>
					Open on the hub
					<ArrowIcon />
				</a>
			)}
			{shown.map((text) => (
				<SessionText key={text} text={text} />
			))}
			{more && (
				<div class="details-body__more" key={session.id}>
					<Disclosure label="More about this session">
						<SessionText text={more} />
					</Disclosure>
				</div>
			)}
			{known.length > 0 && (
				<dl class="details-body__facts">
					{known.map(({ label, value }) => (
						<div class="details-body__fact" key={label}>
							<dt>{label}</dt>
							<dd>{value}</dd>
						</div>
					))}
				</dl>
			)}
			{overlaps.length > 0 && (
				<>
					<h3 class="details-body__heading">
						<OverlapIcon />
						Overlaps with what you saved
					</h3>
					{overlaps.map((row) => (
						<button
							type="button"
							class="details-body__overlap hoverable"
							key={row.id}
							onClick={() => openFromRow(row.id)}
						>
							<span class="details-body__row-time">{row.time}</span>
							<span class="details-body__row-title">{row.title}</span>
						</button>
					))}
				</>
			)}
			{next.length > 0 && (
				<>
					<h3 class="details-body__heading">Next in this room</h3>
					{next.map((row) => (
						<button
							type="button"
							class="details-body__next hoverable"
							key={row.id}
							onClick={() => openFromRow(row.id)}
						>
							<span class="details-body__row-time">{row.time}</span>
							<span class="details-body__row-title">{row.title}</span>
						</button>
					))}
				</>
			)}
		</div>
	);
}
