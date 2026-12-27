const STORE_PREFIX = "sessions-shell-";
const STORED = /^\/(?:index\.html|assets\/.+|icons\/.+)$/;
const NOT_THE_APP = /^\/(?:api\/|assets\/|sessions-snapshot\.json$)/;
const HANGS_AFTER = 4_000;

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

export const isComplete = (stored: string[], files: string[]): boolean =>
	files.every((file) => stored.includes(file));

export function networkFirst<Answer>(
	network: Promise<Answer>,
	copyOnFailure: () => Promise<Answer | undefined>,
	copyOnHang: () => Promise<Answer | undefined>,
): Promise<Answer> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(async () => {
			const copy = await copyOnHang();
			if (copy !== undefined) resolve(copy);
		}, HANGS_AFTER);
		network.then(
			(answer) => {
				clearTimeout(timer);
				resolve(answer);
			},
			async (error) => {
				clearTimeout(timer);
				const copy = await copyOnFailure();
				if (copy === undefined) reject(error);
				else resolve(copy);
			},
		);
	});
}
