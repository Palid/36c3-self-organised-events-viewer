import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import api from "../api/sessions";
import config from "../vercel.json" with { type: "json" };

const SESSIONS_FRESH_MS = 5 * 60_000;

const matches = (source: string, path: string): boolean =>
	new RegExp(`^${source}$`).test(path);

let lastGood: { url: string; response: Response; at: number } | undefined;

async function sessions(request: Request): Promise<Response> {
	const { method, url } = request;
	if (
		(method === "GET" || method === "HEAD") &&
		lastGood?.url === url &&
		Date.now() - lastGood.at < SESSIONS_FRESH_MS
	) {
		return lastGood.response.clone();
	}
	const response = await api.fetch(request);
	if (response.ok) {
		lastGood = { url, response: response.clone(), at: Date.now() };
	}
	return response;
}

async function answer(
	request: Request,
	path: string,
	dir: string,
	page: () => Response | Promise<Response>,
): Promise<Response> {
	if (path === "/api/sessions") return sessions(request);
	if (path === "/index.html") return page();
	const file = Bun.file(join(dir, path));
	if (await file.exists()) return new Response(file);
	if (config.rewrites.some(({ source }) => matches(source, path))) {
		return page();
	}
	return new Response(null, { status: 404 });
}

export function serveLikeHost(options: {
	dir: string;
	port: number;
	page: () => Response | Promise<Response>;
	development: boolean;
}): Bun.Server<undefined> {
	return Bun.serve({
		hostname: "127.0.0.1",
		port: options.port,
		development: options.development,
		idleTimeout: config.functions["api/sessions.ts"].maxDuration,
		async fetch(request) {
			const path = new URL(request.url).pathname;
			const response = await answer(request, path, options.dir, options.page);
			if (!response.headers.has("Cache-Control")) {
				response.headers.set(
					"Cache-Control",
					"public, max-age=0, must-revalidate",
				);
			}
			for (const rule of config.headers) {
				if (!matches(rule.source, path)) continue;
				for (const { key, value } of rule.headers) {
					response.headers.set(key, value);
				}
			}
			return response;
		},
	});
}

if (import.meta.main) {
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

	const server = serveLikeHost({
		dir,
		port: Number(values.port),
		page: () => new Response(index),
		development: false,
	});
	console.log(server.url.href);
}
