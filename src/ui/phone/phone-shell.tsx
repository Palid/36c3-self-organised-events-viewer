import type { ComponentType } from "preact";
import { useLayoutEffect, useState } from "preact/hooks";
import type { View } from "../../core/types";
import { dataStatus, view } from "../../state/store";
import { ClashNotice } from "../shared/clash-notice";
import { DataNotice } from "../shared/data-notice";
import { EmptyState } from "../shared/empty-state";
import { FieldsPanel } from "../shared/fields-panel";
import { HiddenBanner } from "../shared/hidden-banner";
import { setListElement } from "../shared/list-scroll";
import { LoadingScreen } from "../shared/loading-screen";
import { ResultStatus } from "../shared/result-status";
import { SkippedDialog } from "../shared/skipped-dialog";
import { useFocusAcrossLayouts } from "../shared/use-focus-across-layouts";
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

// The same condition as in the stylesheets.
const LOW = "(max-height: 480px)";
// Below this height the header would leave less room than one session needs.
const VERY_LOW = "(max-height: 18.75em)";

function useMedia(query: string): boolean {
	const [matches, setMatches] = useState(() => matchMedia(query).matches);
	useLayoutEffect(() => {
		const media = matchMedia(query);
		const onChange = () => setMatches(media.matches);
		media.addEventListener("change", onChange);
		return () => media.removeEventListener("change", onChange);
	}, [query]);
	return matches;
}

export function PhoneShell() {
	const Sessions = VIEWS[view.value];
	const noticeScrolls = useMedia(LOW);
	const headerScrolls = useMedia(VERY_LOW);
	useFocusAcrossLayouts(`${noticeScrolls} ${headerScrolls}`);
	return (
		<div class="phone-shell">
			{!headerScrolls && <PhoneHeader />}
			<PhoneViewBar />
			{!noticeScrolls && <DataNotice />}
			{!noticeScrolls && <ClashNotice />}
			<ResultStatus />
			<main class="phone-shell__list no-scrollbar" ref={setListElement}>
				{headerScrolls && <PhoneHeader />}
				{noticeScrolls && <DataNotice />}
				{noticeScrolls && <ClashNotice />}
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
