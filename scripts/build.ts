import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

const root = join(import.meta.dir, "..");

const { values } = parseArgs({
	options: { debug: { type: "boolean", default: false } },
});
const outdir = join(root, values.debug ? "dist-debug" : "dist");

await rm(outdir, { recursive: true, force: true });
const result = await Bun.build({
	entrypoints: [join(root, "index.html")],
	outdir,
	target: "browser",
	publicPath: "/",
	minify: true,
	sourcemap: "none",
	define: { "process.env.NODE_ENV": '"production"' },
	features: values.debug ? ["DEBUG"] : [],
	naming: {
		entry: "[name].[ext]",
		chunk: "assets/[name]-[hash].[ext]",
		asset: "assets/[name]-[hash].[ext]",
	},
});
await cp(join(root, "public"), outdir, { recursive: true });

for (const output of result.outputs) {
	const gzipped = Bun.gzipSync(await output.arrayBuffer()).length;
	console.log(`${output.path}: ${output.size} bytes, ${gzipped} gzipped`);
}
