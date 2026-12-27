import type { View } from "../core/types";
import { openSession, selectDay, setSearch, setView } from "./store";

const VIEWS: View[] = ["list", "table", "plan"];

export function startHistory(): void {
	const params = new URLSearchParams(location.search);
	const day = Number(params.get("day"));
	if (Number.isInteger(day) && day >= 1) selectDay(day);
	const view = VIEWS.find((name) => name === params.get("view"));
	if (view) setView(view);
	setSearch(params.get("q") ?? "");
	const session = params.get("s");
	if (session) openSession(session);
}
