import { toPayload } from "./adapter";

const FEED_URL = "https://api.events.ccc.de/congress/2026/schedule.v2.json";

const TOO_FEW = "the feed has too few readable sessions";

const refuse = (
	status: number,
	reason: string,
	headers?: Record<string, string>,
): Response =>
	new Response(JSON.stringify({ error: reason }), {
		status,
		headers: {
			"Content-Type": "application/json",
			"Cache-Control": "no-store",
			...headers,
		},
	});

const broken = (reason: string): Response => {
	console.error(`The sessions could not be loaded: ${reason}`);
	return refuse(502, reason);
};

const reasonFor = (error: unknown): string => {
	if (error instanceof SyntaxError) return "the feed is not valid JSON";
	if (error instanceof DOMException && error.name === "TimeoutError") {
		return "the feed took too long to answer";
	}
	return "the feed could not be reached";
};

const etagOf = async (body: string): Promise<string> => {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(body),
	);
	const hex = Array.from(new Uint8Array(digest, 0, 16), (byte) =>
		byte.toString(16).padStart(2, "0"),
	);
	return `"${hex.join("")}"`;
};

export async function handleSessions(request: Request): Promise<Response> {
	if (request.method !== "GET" && request.method !== "HEAD") {
		return refuse(405, "only GET and HEAD requests are answered", {
			Allow: "GET, HEAD",
		});
	}
	// The CDN stores each address separately, so every new query would ask the feed again.
	if (request.url.includes("?")) {
		return refuse(400, "the address must not have a query");
	}

	let feed: unknown;
	try {
		const response = await fetch(FEED_URL, {
			headers: { Accept: "application/json" },
			signal: AbortSignal.timeout(45_000),
		});
		if (!response.ok) {
			return broken(`the feed answered with status ${response.status}`);
		}
		feed = await response.json();
	} catch (error) {
		return broken(reasonFor(error));
	}

	const result = toPayload(feed);
	if (!result.ok) {
		return broken(
			result.reason === "no readable session" ? TOO_FEW : result.reason,
		);
	}
	const { sessions, skipped } = result.payload;
	if (sessions.length < skipped.length) return broken(TOO_FEW);

	const body = JSON.stringify(result.payload);
	const headers = new Headers({
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "public, max-age=0, must-revalidate",
		"Vercel-CDN-Cache-Control":
			"max-age=300, stale-while-revalidate=86400, stale-if-error=86400",
		ETag: await etagOf(body),
		"X-Generated-At": new Date().toISOString(),
	});
	const feedVersion = result.feedVersion.replace(/[^\x20-\x7e]/g, "");
	if (feedVersion) headers.set("X-Feed-Version", feedVersion);

	return new Response(body, { headers });
}
