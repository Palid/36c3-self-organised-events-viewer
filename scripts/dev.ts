import { join } from "node:path";
import { parseArgs } from "node:util";
import { GET } from "../api/sessions.ts";
import index from "../index.html";

const { values } = parseArgs({
	options: { port: { type: "string", default: "3000" } },
});

const publicDir = join(import.meta.dir, "../public");
const publicRoutes = Object.fromEntries(
	[...new Bun.Glob("**/*").scanSync(publicDir)].map((file) => [
		`/${file}`,
		Bun.file(join(publicDir, file)),
	]),
);

const server = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(values.port),
	development: true,
	routes: {
		...publicRoutes,
		"/api/sessions": { GET },
		"/api/*": new Response(null, { status: 404 }),
		"/*": index,
	},
});
console.log(server.url.href);
