import type { ComponentType } from "preact";
import type { View } from "../../core/types";
import { dataStatus, detailsOpen, view } from "../../state/store";
import { DataNotice } from "../shared/data-notice";
import { EmptyState, GridNotice } from "../shared/empty-state";
import { FieldsPanel } from "../shared/fields-panel";
import { HiddenBanner } from "../shared/hidden-banner";
import { setListElement } from "../shared/list-scroll";
import { LoadingScreen } from "../shared/loading-screen";
import { ResultStatus } from "../shared/result-status";
import { SkippedDialog } from "../shared/skipped-dialog";
import { DetailsPane } from "./details-pane";
import { ListView } from "./list-view";
import { PlanGrid } from "./plan-grid";
import { Sidebar } from "./sidebar";
import { TableView } from "./table-view";
import { Toolbar } from "./toolbar";
import { ViewBar } from "./view-bar";

const VIEWS: Record<View, ComponentType> = {
	list: ListView,
	table: TableView,
	plan: PlanGrid,
};

export function DesktopShell() {
	const Sessions = VIEWS[view.value];
	const scrollbar = view.value === "list" ? "no-scrollbar" : "thin-scrollbar";
	return (
		<div class={`desktop-shell${detailsOpen.value ? " is-details-open" : ""}`}>
			<Sidebar />
			<main class="desktop-shell__main">
				<Toolbar />
				<ViewBar />
				<FieldsPanel />
				<DataNotice />
				<ResultStatus />
				{dataStatus.value.phase === "ready" && <GridNotice />}
				<div class={`desktop-shell__list ${scrollbar}`} ref={setListElement}>
					{dataStatus.value.phase === "ready" ? (
						<>
							<Sessions />
							<HiddenBanner />
							<EmptyState />
						</>
					) : (
						<LoadingScreen />
					)}
				</div>
			</main>
			{detailsOpen.value && <DetailsPane />}
			<SkippedDialog />
		</div>
	);
}
