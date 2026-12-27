import { join } from "node:path";
import { parseArgs } from "node:util";

const SENTINEL = "debug-sentinel:40c3d3b9";
const DEBUG_STYLES = "gallery.css";

async function filesWith(marker: string, dir: string): Promise<string[]> {
	const found: string[] = [];
	for await (const file of new Bun.Glob("**/*").scan({ cwd: dir, dot: true })) {
		const text = await Bun.file(join(dir, file)).text();
		if (file.endsWith(marker) || text.includes(marker)) found.push(file);
	}
	return found;
}

export async function assertNoDebugSentinel(dir: string): Promise<void> {
	const found = await filesWith(SENTINEL, dir);
	if (found.length > 0) {
		throw new Error(
			`${dir} contains the debug sentinel in ${found.join(", ")}: debug code reached the production build`,
		);
	}
	const styled = await filesWith(DEBUG_STYLES, dir);
	if (styled.length > 0) {
		throw new Error(
			`${dir} contains or names ${DEBUG_STYLES} in ${styled.join(", ")}: debug styles reached the production build`,
		);
	}
}

export async function assertDebugSentinel(dir: string): Promise<void> {
	const found = await filesWith(SENTINEL, dir);
	if (found.length === 0) {
		throw new Error(
			`${dir} lacks the debug sentinel: the production check could never fail`,
		);
	}
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: { debug: { type: "boolean", default: false } },
	});
	const root = join(import.meta.dir, "..");
	if (values.debug) await assertDebugSentinel(join(root, "dist-debug"));
	else await assertNoDebugSentinel(join(root, "dist"));
}
