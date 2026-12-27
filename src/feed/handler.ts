import type { Snapshot } from "../core/types";
import { toPayload } from "./adapter";

const FEED_URL = "https://api.events.ccc.de/congress/2026/schedule.v2.json";

const KEEP_MS = 60_000;
const GIVE_UP_AFTER_MS = 100_000;

interface Answer {
	status: number;
	body: string;
	headers: Record<string, string>;
}

const TOO_FEW = "the feed has too few readable sessions";

const refuse = (
	status: number,
	reason: string,
	headers?: Record<string, string>,
): Answer => ({
	status,
	body: JSON.stringify({ error: reason }),
	headers: {
		"Content-Type": "application/json",
		"Cache-Control": "no-store",
		...headers,
	},
});

const broken = (reason: string): Answer => {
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

// What the feed holds, or the reason why it could not be read.
export async function readFeed(limitMs: number): Promise<Snapshot | string> {
	let feed: unknown;
	try {
		const response = await fetch(FEED_URL, {
			headers: { Accept: "application/json" },
			signal: AbortSignal.timeout(limitMs),
		});
		if (!response.ok) {
			return `the feed answered with status ${response.status}`;
		}
		feed = await response.json();
	} catch (error) {
		return reasonFor(error);
	}

	const result = toPayload(feed);
	if (!result.ok) {
		return result.reason === "no readable session" ? TOO_FEW : result.reason;
	}
	const { payload, feedVersion } = result;
	if (payload.sessions.length < payload.skipped.length) return TOO_FEW;
	return {
		generatedAt: new Date().toISOString(),
		etag: await etagOf(JSON.stringify(payload)),
		feedVersion,
		payload,
	};
}

function serve({ generatedAt, etag, feedVersion, payload }: Snapshot): Answer {
	const headers: Record<string, string> = {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "public, max-age=0, must-revalidate",
		"Vercel-CDN-Cache-Control":
			"max-age=300, stale-while-revalidate=86400, stale-if-error=86400",
		ETag: etag,
		"X-Generated-At": generatedAt,
	};
	const version = feedVersion.replace(/[^\x20-\x7e]/g, "");
	if (version) headers["X-Feed-Version"] = version;

	return { status: 200, body: JSON.stringify(payload), headers };
}

export function createSessionsHandler(): (
	request: Request,
) => Promise<Response> {
	let running: Promise<Answer> | undefined;
	let kept: { answer: Answer; at: number } | undefined;

	const readAndKeep = async (): Promise<Answer> => {
		try {
			const read = await readFeed(GIVE_UP_AFTER_MS);
			if (typeof read === "string") return broken(read);
			const answer = serve(read);
			kept = { answer, at: Date.now() };
			return answer;
		} finally {
			running = undefined;
		}
	};

	const answerTo = async (request: Request): Promise<Answer> => {
		if (request.method !== "GET" && request.method !== "HEAD") {
			return refuse(405, "only GET and HEAD requests are answered", {
				Allow: "GET, HEAD",
			});
		}
		// The CDN stores each address separately, so every new query would get past its copy.
		if (request.url.includes("?")) {
			return refuse(400, "the address must not have a query");
		}
		if (kept && Date.now() - kept.at < KEEP_MS) return kept.answer;
		running ??= readAndKeep();
		return running;
	};

	return async (request) => {
		const { body, ...init } = await answerTo(request);
		return new Response(body, init);
	};
}
