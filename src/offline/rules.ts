const STORE_PREFIX = "sessions-shell-";
const STORED = /^\/(?:index\.html|assets\/.+|icons\/.+)$/;
const NOT_THE_APP = /^\/(?:api|assets)\//;

export const isStored = (path: string): boolean => STORED.test(path);

export const storeName = (version: string): string => STORE_PREFIX + version;

export const oldStores = (names: string[], current: string): string[] =>
	names.filter((name) => name.startsWith(STORE_PREFIX) && name !== current);

export function handling(
	request: Pick<Request, "method" | "mode" | "url">,
	origin: string,
	files: string[],
): "page" | "file" | "browser" {
	const url = new URL(request.url);
	if (request.method !== "GET" || url.origin !== origin) return "browser";
	if (request.mode === "navigate") {
		return NOT_THE_APP.test(url.pathname) ? "browser" : "page";
	}
	return files.includes(url.pathname + url.search) ? "file" : "browser";
}
