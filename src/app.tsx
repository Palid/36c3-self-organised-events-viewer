import { layout } from "./state/store";
import { DesktopShell } from "./ui/desktop/desktop-shell";
import { PhoneShell } from "./ui/phone/phone-shell";
import { useFocusAcrossLayouts } from "./ui/shared/use-focus-across-layouts";

export function App() {
	useFocusAcrossLayouts(layout.value);
	return layout.value === "desktop" ? <DesktopShell /> : <PhoneShell />;
}
