import { feature } from "bun:bundle";
import { render } from "preact";
import { App } from "./app";
import { startData } from "./data/loader";
import { registerOffline } from "./offline/register";
import { startClock } from "./state/clock";
import { startEnvironment } from "./state/environment";
import { startHistory } from "./state/history";
import { loadSettings, startPersistence } from "./state/persist";
import { applySettings, startWithLanguages } from "./state/store";

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element");

startWithLanguages([navigator.language, ...(navigator.languages ?? [])]);
applySettings(loadSettings());
startEnvironment();
if (feature("DEBUG")) {
	console.debug("debug-sentinel:40c3d3b9 debug build");
	document.documentElement.dataset.build = "debug";
	const galleryStyles = document.createElement("link");
	galleryStyles.rel = "stylesheet";
	galleryStyles.href = "/gallery.css";
	document.head.append(galleryStyles);
	const { bootDebug } = await import("./debug/boot");
	const debug = await bootDebug();
	startHistory();
	startPersistence();
	if (!debug.clock) startClock();
	if (!debug.data) startData();
	const Screen = debug.screen ?? App;
	render(<Screen />, root);
} else {
	startHistory();
	startPersistence();
	startClock();
	startData();
	registerOffline();
	render(<App />, root);
}
