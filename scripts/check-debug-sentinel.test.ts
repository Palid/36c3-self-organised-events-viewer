import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	assertDebugSentinel,
	assertNoDebugSentinel,
} from "./check-debug-sentinel";

const ENTRY = `import { feature } from "bun:bundle";

if (feature("DEBUG")) {
	console.debug("debug-sentinel:40c3d3b9");
}
console.log("production");
`;

let dir: string;
let outdir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "debug-sentinel-"));
	outdir = join(dir, "out");
	await Bun.write(join(dir, "entry.ts"), ENTRY);
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

async function build(features: string[]): Promise<void> {
	await Bun.build({
		entrypoints: [join(dir, "entry.ts")],
		outdir,
		minify: true,
		features,
	});
	expect(await Bun.file(join(outdir, "entry.js")).text()).toContain(
		"production",
	);
}

test("a production build passes the production check and fails the debug check", async () => {
	await build([]);
	await assertNoDebugSentinel(outdir);
	await expect(assertDebugSentinel(outdir)).rejects.toThrow("lacks");
});

test("a debug build passes the debug check and fails the production check", async () => {
	await build(["DEBUG"]);
	await assertDebugSentinel(outdir);
	await expect(assertNoDebugSentinel(outdir)).rejects.toThrow("entry.js");
});

test("a sentinel in a nested file fails the production check", async () => {
	await build([]);
	await Bun.write(
		join(outdir, "assets/chunk.js"),
		'console.log("debug-sentinel:40c3d3b9");',
	);
	await expect(assertNoDebugSentinel(outdir)).rejects.toThrow(
		"assets/chunk.js",
	);
});

test("the debug stylesheet fails the production check", async () => {
	await build([]);
	await Bun.write(join(outdir, "gallery.css"), "");
	await expect(assertNoDebugSentinel(outdir)).rejects.toThrow("gallery.css");
});

test("a reference to the debug stylesheet fails the production check", async () => {
	await build([]);
	await Bun.write(join(outdir, "assets/chunk.js"), 'load("/gallery.css");');
	await expect(assertNoDebugSentinel(outdir)).rejects.toThrow(
		"assets/chunk.js",
	);
});
