import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { GET } from "../api/sessions";

const { values } = parseArgs({
	options: {
		dir: { type: "string", default: "dist" },
		port: { type: "string", default: "3000" },
	},
});
const dir = resolve(import.meta.dir, "..", values.dir);
const index = Bun.file(join(dir, "index.html"));
if (!(await index.exists())) {
	throw new Error(`${dir} has no index.html; build it first`);
}

const server = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(values.port),
	routes: {
		"/api/sessions": { GET },
		"/api/*": new Response(null, { status: 404 }),
	},
	async fetch(request) {
		const path = new URL(request.url).pathname;
		const file = Bun.file(join(dir, path));
		if (await file.exists()) return new Response(file);
		if (path.startsWith("/assets/")) return new Response(null, { status: 404 });
		return new Response(index);
	},
});
console.log(server.url.href);
