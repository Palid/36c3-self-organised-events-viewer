import { otherDayRange, startLabel } from "./details";
import { fieldByKey, fieldNoun, TABLE_ORDER, visibleColumns } from "./fields";
import { BY_TIME, type Sort } from "./query";
import { statusOf, whenLabel } from "./time";
import type { FieldDef, Session } from "./types";

export const TABLE_CHROME = 104;

export const tableColumns = (
	show: string[],
	detailsOpen: boolean,
	containerWidth: number,
): FieldDef[] => {
	const fits = visibleColumns(
		show,
		detailsOpen ? containerWidth - TABLE_CHROME : Infinity,
	);
	return TABLE_ORDER.filter(
		(f) => fits.includes(f) || (f.key === "date" && show.includes(f.key)),
	);
};

export const tableMinWidth = (columns: FieldDef[]): number => {
	const others = columns.filter((f) => f.key !== "title");
	const titleGivesWay = others.every((f) => f.key === "date");
	return (titleGivesWay ? others : columns).reduce(
		(width, f) => width + f.minWidth,
		TABLE_CHROME,
	);
};

export const ariaSort = (
	sort: Sort,
	key: string,
): "none" | "ascending" | "descending" => {
	if (sort.key !== key) return "none";
	return sort.direction === 1 ? "ascending" : "descending";
};

export const sortNote = (sort: Sort): string =>
	`Sorted by ${fieldNoun(fieldByKey(sort.key))}`;

export const startRepeats = (
	rows: Session[],
	index: number,
	sort: Sort,
): boolean =>
	sort.key === BY_TIME.key &&
	rows[index - 1]?.start.getTime() === rows[index]?.start.getTime();

export const cellText = (
	field: FieldDef,
	s: Session,
	shownDay = s.day,
): string => (field.key === "date" ? startLabel(s, shownDay) : field.cell(s));

export const cellTitle = (
	field: FieldDef,
	s: Session,
	now: Date,
	shownDay = s.day,
): string => {
	if (field.key === "date") return otherDayRange(s, shownDay) || field.cell(s);
	return field.key === "duration" && statusOf(s, now) === "live"
		? `${field.cell(s)}, ${whenLabel(s, now)}`
		: field.cell(s);
};
