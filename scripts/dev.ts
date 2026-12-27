import { join } from "node:path";
import { parseArgs } from "node:util";
import { $ } from "bun";
import { serveLikeHost } from "./preview";

const { values } = parseArgs({
	options: { port: { type: "string", default: "3000" } },
});

const buildScript = join(import.meta.dir, "build.ts");
const dir = join(import.meta.dir, "../dist-debug");
const index = join(dir, "index.html");

try {
	const server = serveLikeHost({
		dir,
		port: Number(values.port),
		development: true,
		async page() {
			// Bun.serve ignores --feature for the pages it bundles, so every page load runs the debug build.
			const build = await $`bun ${buildScript} --debug`.quiet().nothrow();
			if (build.exitCode !== 0) {
				return new Response(build.stderr.toString(), { status: 500 });
			}
			return new Response(Bun.file(index));
		},
	});
	console.log(server.url.href);
} catch (error) {
	// bun --hot would stay alive without a server and wait for a file change.
	console.error(error);
	process.exit(1);
}
