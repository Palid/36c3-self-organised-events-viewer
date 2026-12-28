import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { fieldRows, fieldsMoved } from "../../core/summaries";
import {
	activeFields,
	available,
	closeFieldsPanel,
	daySessions,
	fields,
	fieldsPanelOpen,
	layout,
	resetFields,
	savedSessions,
	searchOnlyTableFields,
	toggleFieldUse,
} from "../../state/store";
import { ResultStatus } from "./result-status";
import { clickedButton, returnFocus, useModal } from "./use-modal";

export function FieldsPanel() {
	if (!fieldsPanelOpen.value) return null;
	return layout.value === "desktop" ? <DesktopPanel /> : <PhonePanel />;
}

// Stands in for the phone's button when the window grew while the panel was open.
const editButton = () =>
	document.querySelector<HTMLElement>(".sidebar__action[aria-expanded]");

function DesktopPanel() {
	const ref = useRef<HTMLDialogElement>(null);
	useLayoutEffect(() => {
		const dialog = ref.current;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") closeFieldsPanel();
		};
		const opener = clickedButton();
		const onFocusIn = ({ target }: FocusEvent) => {
			if (!(target instanceof Element) || target === opener) return;
			if (target.closest(".fields-panel, [data-opens-fields]")) return;
			closeFieldsPanel();
		};
		document.addEventListener("keydown", onKeyDown);
		document.addEventListener("focusin", onFocusIn);
		dialog?.show();
		return () => {
			document.removeEventListener("keydown", onKeyDown);
			document.removeEventListener("focusin", onFocusIn);
			dialog?.close();
			const focused = document.activeElement;
			// WebKit leaves the focus in the closed dialog. Focus that has already moved on stays where the visitor put it.
			if (focused === document.body || dialog?.contains(focused)) {
				returnFocus(opener, editButton);
			}
		};
	}, []);

	return (
		<div class="fields-panel__place">
			<dialog
				ref={ref}
				class="fields-panel is-desktop thin-scrollbar"
				aria-label="Fields"
			>
				<table class="fields-panel__table">
					<thead>
						<tr>
							<th scope="col" class="fields-panel__name">
								<h2 class="display fields-panel__title">Fields</h2>
							</th>
							<th scope="col">Show in table</th>
							<th scope="col">Search in</th>
							<th scope="col">Filter by</th>
						</tr>
					</thead>
					<FieldGroups withShow />
				</table>
				<LastSwitchNotes withShow />
				<div class="fields-panel__actions">
					<button
						type="button"
						class="fields-panel__action hoverable"
						onClick={searchOnlyTableFields}
					>
						Search only what the table shows
					</button>
					<ResetButton dialog={ref} />
				</div>
			</dialog>
			<button
				type="button"
				class="fields-panel__outside"
				aria-label="Close the field list"
				tabIndex={-1}
				// Focus stays in the dialog, so closing it returns focus to the control that opened it.
				onMouseDown={(event) => event.preventDefault()}
				onClick={closeFieldsPanel}
			/>
		</div>
	);
}

function PhonePanel() {
	const ref = useModal(true, closeFieldsPanel);
	return (
		<dialog ref={ref} class="fields-panel is-phone" aria-label="Fields">
			<div class="fields-panel__screen">
				<div class="fields-panel__bar">
					<h2 class="display fields-panel__title">Fields</h2>
					<button
						type="button"
						class="fields-panel__action hoverable"
						onClick={closeFieldsPanel}
					>
						Close
					</button>
				</div>
				<div class="fields-panel__scroll no-scrollbar">
					<table class="fields-panel__table">
						<thead>
							<tr>
								<td class="fields-panel__name" />
								<th scope="col">Search in</th>
								<th scope="col">Filter by</th>
							</tr>
						</thead>
						<FieldGroups />
					</table>
					<LastSwitchNotes />
					{fieldsMoved(fields.value, available.value) && (
						<div class="fields-panel__actions">
							<ResetButton dialog={ref} />
						</div>
					)}
				</div>
			</div>
			<ResultStatus onlyChanges />
		</dialog>
	);
}

function ResetButton({
	dialog,
}: {
	dialog: RefObject<HTMLDialogElement | null>;
}) {
	if (!fieldsMoved(fields.value, available.value)) return null;
	return (
		<button
			type="button"
			class="fields-panel__action hoverable"
			onClick={() => {
				// The button disappears with the reset, which would drop keyboard focus to the page.
				dialog.current?.querySelector("input")?.focus();
				resetFields();
			}}
		>
			Reset
		</button>
	);
}

const LAST_NOTE = {
	show: {
		id: "fields-panel-last-column",
		text: "The table needs at least one column.",
	},
	search: {
		id: "fields-panel-last-search",
		text: "Search needs at least one field.",
	},
};

const isLast = (use: keyof typeof LAST_NOTE): boolean =>
	activeFields.value[use].length === 1;

function LastSwitchNotes({ withShow = false }: { withShow?: boolean }) {
	const notes = [
		withShow && isLast("show") && LAST_NOTE.show,
		isLast("search") && LAST_NOTE.search,
	].filter((note) => note !== false);
	if (notes.length === 0) return null;
	return (
		<div class="fields-panel__last">
			{notes.map(({ id, text }) => (
				<p key={id} id={id} class="fields-panel__note">
					{text}
				</p>
			))}
		</div>
	);
}

function FieldGroups({ withShow = false }: { withShow?: boolean }) {
	return fieldRows(
		available.value,
		activeFields.value,
		daySessions.value,
		savedSessions.value,
	).map((group) => (
		<tbody key={group.name}>
			<tr>
				<th
					scope="rowgroup"
					colSpan={withShow ? 4 : 3}
					class="fields-panel__name fields-panel__group"
				>
					{group.name}
				</th>
			</tr>
			{group.rows.map((row) => (
				<tr key={row.key} class="fields-panel__row">
					<th scope="row" class="fields-panel__name">
						<span class="fields-panel__label">{row.label}</span>{" "}
						{row.note && <span class="fields-panel__note">{row.note}</span>}
					</th>
					{withShow && (
						<td>
							<Switch
								name={row.showName}
								on={row.show}
								lastNote={
									row.show && isLast("show") ? LAST_NOTE.show.id : undefined
								}
								flip={() => toggleFieldUse("show", row.key)}
							/>
						</td>
					)}
					<td>
						{row.canSearch ? (
							<Switch
								name={row.searchName}
								on={row.search}
								lastNote={
									row.search && isLast("search")
										? LAST_NOTE.search.id
										: undefined
								}
								flip={() => toggleFieldUse("search", row.key)}
							/>
						) : (
							<span class="fields-panel__note" title="Nothing to search">
								none
							</span>
						)}
					</td>
					<td>
						{row.canFilter ? (
							<Switch
								name={row.filterName}
								on={row.filter}
								flip={() => toggleFieldUse("filter", row.key)}
							/>
						) : (
							<span
								class="fields-panel__note"
								title={row.canSearch ? "Free text: use search" : undefined}
							>
								{row.canSearch ? "text" : "none"}
							</span>
						)}
					</td>
				</tr>
			))}
		</tbody>
	));
}

function Switch({
	name,
	on,
	lastNote,
	flip,
}: {
	name: string;
	on: boolean;
	lastNote?: string | undefined;
	flip: () => void;
}) {
	return (
		<label class="fields-panel__switch">
			<input
				type="checkbox"
				aria-label={name}
				aria-disabled={lastNote ? true : undefined}
				aria-describedby={lastNote}
				checked={on}
				onClick={(event) => {
					if (lastNote) event.preventDefault();
				}}
				onChange={flip}
			/>
		</label>
	);
}
