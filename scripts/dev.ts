import { join } from "node:path";
import { parseArgs } from "node:util";
import { $ } from "bun";
import { GET } from "../api/sessions";

const { values } = parseArgs({
	options: { port: { type: "string", default: "3000" } },
});

const buildScript = join(import.meta.dir, "build.ts");
const dir = join(import.meta.dir, "../dist-debug");
const index = join(dir, "index.html");

const server = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(values.port),
	development: true,
	routes: {
		"/api/sessions": { GET },
		"/api/*": new Response(null, { status: 404 }),
	},
	async fetch(request) {
		const path = new URL(request.url).pathname;
		const file = Bun.file(join(dir, path));
		if (path !== "/index.html" && (await file.exists())) {
			return new Response(file);
		}
		if (path.startsWith("/assets/")) return new Response(null, { status: 404 });
		// Bun.serve ignores --feature for the pages it bundles, so every page load runs the debug build.
		const build = await $`bun ${buildScript} --debug`.quiet().nothrow();
		if (build.exitCode !== 0) {
			return new Response(build.stderr.toString(), { status: 500 });
		}
		return new Response(Bun.file(index));
	},
});
console.log(server.url.href);
