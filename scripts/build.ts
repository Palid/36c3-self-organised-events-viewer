import { cp, rm } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = join(import.meta.dir, "..");

const { values } = parseArgs({
	options: { debug: { type: "boolean", default: false } },
});
const outdir = join(root, values.debug ? "dist-debug" : "dist");

await rm(outdir, { recursive: true, force: true });
// Bun writes files named in url() into the stylesheet as data: addresses, which delays the first paint and which the security policy forbids for fonts.
const stylesheetAssets: Bun.BunPlugin = {
	name: "stylesheet-assets",
	setup(build) {
		build.onResolve({ filter: /\.(?:woff2|svg)$/ }, async (args) => {
			if (!args.importer.endsWith(".css")) return;
			const file = Bun.file(resolve(dirname(args.importer), args.path));
			const hash = new Bun.CryptoHasher("sha256")
				.update(await file.arrayBuffer())
				.digest("hex")
				.slice(0, 8);
			const extension = extname(args.path);
			const name = `assets/${basename(args.path, extension)}-${hash}${extension}`;
			await Bun.write(join(outdir, name), file);
			return { path: `/${name}`, external: true };
		});
	},
};

const debugStyles: Bun.BunPlugin = {
	name: "debug-styles",
	setup(build) {
		build.onResolve({ filter: /gallery\.css$/ }, (args) => {
			if (args.importer === "") return;
			throw new Error(
				`${args.importer} imports the debug-only gallery.css; src/main.tsx links it in debug builds`,
			);
		});
	},
};

const result = await Bun.build({
	entrypoints: [
		join(root, "index.html"),
		...(values.debug ? [join(root, "src/styles/gallery.css")] : []),
	],
	outdir,
	plugins: [stylesheetAssets, debugStyles],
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
