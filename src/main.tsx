import { feature } from "bun:bundle";
import { render } from "preact";
import { App } from "./app.tsx";

if (feature("DEBUG")) {
	document.documentElement.dataset.build = "debug";
	console.debug("debug-sentinel:40c3d3b9 debug build");
}

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element");
render(<App />, root);
