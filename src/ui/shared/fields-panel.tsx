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
	searchOnlyTableFields,
	toggleFieldUse,
} from "../../state/store";
import { useModal } from "./use-modal";

export function FieldsPanel() {
	if (!fieldsPanelOpen.value) return null;
	return layout.value === "desktop" ? <DesktopPanel /> : <PhonePanel />;
}

function DesktopPanel() {
	const ref = useRef<HTMLDialogElement>(null);
	useLayoutEffect(() => {
		const dialog = ref.current;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") closeFieldsPanel();
		};
		const opener = document.activeElement;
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
					{fieldsMoved(fields.value, available.value) && (
						<div class="fields-panel__actions">
							<ResetButton dialog={ref} />
						</div>
					)}
				</div>
			</div>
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

function FieldGroups({ withShow = false }: { withShow?: boolean }) {
	return fieldRows(available.value, activeFields.value, daySessions.value).map(
		(group) => (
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
									flip={() => toggleFieldUse("show", row.key)}
								/>
							</td>
						)}
						<td>
							<Switch
								name={row.searchName}
								on={row.search}
								flip={() => toggleFieldUse("search", row.key)}
							/>
						</td>
						<td>
							{row.canFilter ? (
								<Switch
									name={row.filterName}
									on={row.filter}
									flip={() => toggleFieldUse("filter", row.key)}
								/>
							) : (
								<span class="fields-panel__note" title="Free text: use search">
									text
								</span>
							)}
						</td>
					</tr>
				))}
			</tbody>
		),
	);
}

function Switch({
	name,
	on,
	flip,
}: {
	name: string;
	on: boolean;
	flip: () => void;
}) {
	return (
		<label class="fields-panel__switch">
			<input type="checkbox" aria-label={name} checked={on} onChange={flip} />
		</label>
	);
}
