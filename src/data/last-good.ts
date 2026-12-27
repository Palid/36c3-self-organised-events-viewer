import type { Payload } from "../core/types";
import { isPayload } from "../core/wire";

const CACHE = "sessions-data-v1";
const KEY = "/api/sessions";
const CONFIRMED_KEY = "/api/sessions/confirmed-at";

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

// An entry of its own, so that unchanged data does not mean writing megabytes again.
export async function confirmLastGood(
	etag: string,
	dataAt: Date,
): Promise<void> {
	try {
		const cache = await caches.open(CACHE);
		await cache.put(
			CONFIRMED_KEY,
			new Response(null, {
				headers: { etag, "x-generated-at": dataAt.toISOString() },
			}),
		);
	} catch {
		// The copy then keeps the time it was written with.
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
		const confirmed = await cache.match(CONFIRMED_KEY).catch(() => undefined);
		// Another etag means that newer data was confirmed but could not be stored.
		const confirmedAt =
			confirmed?.headers.get("etag") === etag
				? Date.parse(String(confirmed.headers.get("x-generated-at")))
				: 0;
		return {
			payload,
			etag,
			dataAt: new Date(Math.max(Date.parse(generatedAt), confirmedAt || 0)),
		};
	} catch {
		return null;
	}
}
