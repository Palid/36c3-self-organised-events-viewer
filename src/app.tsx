import { layout } from "./state/store";
import { DesktopShell } from "./ui/desktop/desktop-shell";
import { PhoneShell } from "./ui/phone/phone-shell";

export function App() {
	return layout.value === "desktop" ? <DesktopShell /> : <PhoneShell />;
}
