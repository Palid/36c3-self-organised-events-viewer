import type { Payload } from "../core/types";
import { isPayload } from "../core/wire";

const CACHE = "sessions-data-v1";
const KEY = "/api/sessions";

export async function writeLastGood(
	body: string,
	etag: string,
	dataAt: Date,
): Promise<void> {
	try {
		const cache = await caches.open(CACHE);
		await cache.put(
			KEY,
			new Response(body, {
				headers: { etag, "x-generated-at": dataAt.toISOString() },
			}),
		);
	} catch {
		// Private windows and full devices refuse storage; the app works without the copy.
	}
}

export async function readLastGood(): Promise<{
	payload: Payload;
	etag: string;
	dataAt: Date;
} | null> {
	try {
		const cache = await caches.open(CACHE);
		const copy = await cache.match(KEY);
		// Stryker disable next-line ConditionalExpression: without this line the next one throws and the catch returns null as well
		if (copy === undefined) return null;
		const etag = copy.headers.get("etag");
		const generatedAt = copy.headers.get("x-generated-at");
		const payload: unknown = await copy.json();
		if (etag === null || generatedAt === null || !isPayload(payload)) {
			return null;
		}
		return { payload, etag, dataAt: new Date(generatedAt) };
	} catch {
		return null;
	}
}
