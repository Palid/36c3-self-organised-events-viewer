import type { ComponentType } from "preact";
import type { View } from "../../core/types";
import { dataStatus, view } from "../../state/store";
import { DataNotice } from "../shared/data-notice";
import { EmptyState } from "../shared/empty-state";
import { FieldsPanel } from "../shared/fields-panel";
import { HiddenBanner } from "../shared/hidden-banner";
import { setListElement } from "../shared/list-scroll";
import { LoadingScreen } from "../shared/loading-screen";
import { ResultStatus } from "../shared/result-status";
import { SkippedDialog } from "../shared/skipped-dialog";
import { PhoneBottomBar } from "./phone-bottom-bar";
import { PhoneCondensed } from "./phone-condensed";
import { PhoneDetails } from "./phone-details";
import { PhoneFilters } from "./phone-filters";
import { PhoneHeader } from "./phone-header";
import { PhoneList } from "./phone-list";
import { PhonePlan } from "./phone-plan";
import { PhoneViewBar } from "./phone-view-bar";

const VIEWS: Record<View, ComponentType> = {
	list: PhoneList,
	table: PhoneCondensed,
	plan: PhonePlan,
};

export function PhoneShell() {
	const Sessions = VIEWS[view.value];
	return (
		<div class="phone-shell">
			<PhoneHeader />
			<PhoneViewBar />
			<DataNotice />
			<ResultStatus />
			<main class="phone-shell__list no-scrollbar" ref={setListElement}>
				{dataStatus.value.phase === "ready" ? (
					<>
						<Sessions />
						<HiddenBanner />
						<EmptyState />
					</>
				) : (
					<LoadingScreen />
				)}
			</main>
			<PhoneBottomBar />
			<PhoneFilters />
			<PhoneDetails />
			<FieldsPanel />
			<SkippedDialog />
		</div>
	);
}
