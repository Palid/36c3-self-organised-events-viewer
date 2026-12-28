import { useComputed, useSignal } from "@preact/signals";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { TYPE_CLASS } from "../../core/colours";
import { dayLabels } from "../../core/days";
import { detailsLabel, hubLabel } from "../../core/details";
import { emptyToday, fieldByKey, TYPE_LABEL } from "../../core/fields";
import { rowJumps } from "../../core/jump";
import { overlapOf, sharedMinutes } from "../../core/overlaps";
import {
	ariaSort,
	cellText,
	cellTitle,
	startRepeats,
	tableColumns,
	tableMinWidth,
} from "../../core/table";
import { statusOf } from "../../core/time";
import type { FieldDef, Session } from "../../core/types";
import {
	activeFields,
	activeSort,
	current,
	day,
	daySessions,
	detailsOpen,
	now,
	openSession,
	savedSessions,
	schedule,
	sortBy,
	tableGroups,
} from "../../state/store";
import { Citizen } from "../shared/citizen";
import { ArrowIcon, OverlapIcon, SortIcon } from "../shared/icons";
import { ProgressPie } from "../shared/progress-pie";
import { StarButton } from "../shared/star-button";

// The widths in the rules are pixels at this text size, and grow with the visitor's own.
const DEFAULT_TEXT_SIZE = 16;

interface RowProps {
	session: Session;
	columns: FieldDef[];
	selected: boolean;
	repeat: boolean;
	jump: string | undefined;
}

function OverlapCell({ session }: { session: Session }) {
	const saved = savedSessions.value;
	const { others, parts, share, against } = overlapOf(session, saved);
	const [first] = others;
	if (!first) return null;
	if (!saved.some(({ id }) => id === session.id)) {
		return <span class="table-view__if-saved">{share} if saved</span>;
	}
	const most = others.reduce(
		(best, other) =>
			sharedMinutes(session, other) > sharedMinutes(session, best)
				? other
				: best,
		first,
	);
	return (
		<span class="table-view__overlap">
			<span
				class={`table-view__bar ${TYPE_CLASS[session.type]}`}
				aria-hidden="true"
			>
				{parts.map((part) => (
					<span
						key={part.at}
						class="overlap-stripes"
						style={{ left: `${part.at}%`, width: `${part.length}%` }}
					/>
				))}
			</span>
			<strong>{share}</strong>
			<span
				class="table-view__text"
				title={
					others.length === 1
						? most.title
						: `${most.title} and ${others.length - 1} more`
				}
			>
				{against}
			</span>
		</span>
	);
}

function Row({ session, columns, selected, repeat, jump }: RowProps) {
	const time = now.value;
	const status = statusOf(session, time);
	const shows = (name: string) => columns.some(({ key }) => key === name);
	const namesDay = shows("date") && session.day !== day.value;
	return (
		<tr
			class={`table-view__row hoverable${selected ? ` plane ${TYPE_CLASS[session.type]}` : ""}${namesDay ? " names-day" : ""}`}
			data-j={jump}
		>
			{columns.map((field) => {
				const { key } = field;
				const text = cellText(field, session, day.value);
				const title = cellTitle(field, session, time, day.value);
				if (key === "title") {
					return (
						<th key={key} scope="row" title={title}>
							<span class="table-view__title">
								<Citizen
									type={session.type}
									size={22}
									over={status === "over"}
									label={TYPE_LABEL[session.type]}
								/>
								<span class="table-view__text">{text}</span>
							</span>
						</th>
					);
				}
				if (key === "duration" && status === "live") {
					return (
						<td key={key} title={title}>
							<span class="table-view__progress">
								<ProgressPie session={session} />
								<span class="table-view__text">{text}</span>
							</span>
						</td>
					);
				}
				if (key === "overlap") {
					return (
						<td key={key}>
							<OverlapCell session={session} />
						</td>
					);
				}
				const start = `start-time${repeat ? " is-repeat" : ""}`;
				return (
					<td
						key={key}
						class={`is-${key}${key === "date" ? ` ${start}` : ""}`}
						title={title}
					>
						{key === "date" && namesDay ? (
							<span class="table-view__day-and-time">{text}</span>
						) : (
							text
						)}
					</td>
				);
			})}
			<td class="table-view__actions">
				<div>
					<button
						type="button"
						class="table-view__open cover"
						data-session={session.id}
						aria-label={detailsLabel(session.title)}
						aria-current={selected ? "true" : undefined}
						onClick={() => openSession(session.id)}
					/>
					<StarButton session={session} />
					{session.url && (
						<a
							class="table-view__hub hoverable"
							href={session.url}
							target="_blank"
							rel="noopener"
							aria-label={hubLabel(session.title)}
						>
							<ArrowIcon />
						</a>
					)}
				</div>
			</td>
		</tr>
	);
}

export function TableView() {
	const container = useRef<HTMLDivElement>(null);
	const width = useSignal(0);
	// Browsers report an error when the sessions arrive during a ResizeObserver callback, so every render measures instead.
	useLayoutEffect(() => {
		const element = container.current;
		if (!element) return;
		const measure = () => {
			const textSize = Number.parseFloat(
				getComputedStyle(document.documentElement).fontSize,
			);
			width.value =
				(element.getBoundingClientRect().width * DEFAULT_TEXT_SIZE) / textSize;
		};
		measure();
		window.addEventListener("resize", measure, { passive: true });
		return () => window.removeEventListener("resize", measure);
	});

	// Kept while the columns stay the same, so that opening another session redraws two rows and not the whole day.
	const columns = useComputed(() => {
		const empty = emptyToday(
			fieldByKey("overlap"),
			daySessions.value,
			savedSessions.value,
		);
		const show = activeFields.value.show.filter(
			(key) => key !== "overlap" || !empty,
		);
		return tableColumns(
			show.length ? show : ["title"],
			detailsOpen.value,
			width.value,
		);
	}).value;
	const groups = tableGroups.value;
	const sort = activeSort.value;
	const time = now.value;
	const jumps = useMemo(
		() => rowJumps(groups, time, sort),
		[groups, time, sort],
	);
	const selectedId = current.value?.id;
	const shownDay = schedule.value?.days.find(
		({ index }) => index === day.value,
	);

	const isShort = columns.map(({ key }) => key).join() === "date,title";

	return (
		<div
			ref={container}
			class={`table-view__frame${isShort ? " is-short" : ""}`}
		>
			<table
				class="table-view"
				style={{ minWidth: `${tableMinWidth(columns) / DEFAULT_TEXT_SIZE}rem` }}
			>
				{shownDay && (
					<caption class="visually-hidden">
						Sessions on {dayLabels(shownDay).long}
					</caption>
				)}
				<thead>
					<tr>
						{columns.map(({ key, label, width }) => (
							<th
								key={key}
								scope="col"
								class={`is-${key}`}
								aria-sort={ariaSort(sort, key)}
								style={{ "--width": `${width}%` }}
							>
								<button
									type="button"
									class="table-view__sort"
									onClick={() => sortBy(key)}
								>
									{key === "overlap" && (
										<span class="table-view__mark">
											<OverlapIcon />
										</span>
									)}
									{label}{" "}
									{sort.key === key && (
										<SortIcon descending={sort.direction === -1} />
									)}
								</button>
							</th>
						))}
						<th scope="col" class="table-view__actions">
							<span class="visually-hidden">Save and open</span>
						</th>
					</tr>
				</thead>
				{groups.map(({ id, heading, sessions }) => (
					<tbody key={id}>
						{heading && (
							<tr>
								<th
									scope="rowgroup"
									class="table-view__heading display"
									colSpan={columns.length + 1}
								>
									{heading}
								</th>
							</tr>
						)}
						{sessions.map((session, index) => (
							<Row
								key={session.id}
								session={session}
								columns={columns}
								selected={session.id === selectedId}
								repeat={startRepeats(sessions, index, sort)}
								jump={jumps.get(session.id)}
							/>
						))}
					</tbody>
				))}
			</table>
		</div>
	);
}
