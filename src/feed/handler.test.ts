import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	setSystemTime,
	spyOn,
} from "bun:test";
import api from "../../api/sessions";
import config from "../../vercel.json" with { type: "json" };
import { toPayload } from "./adapter";
import saved from "./fixtures/schedule-v2.json";

const { schedule } = saved;
const goodFeed = {
	schedule: { ...schedule, events: schedule.events.slice(0, 47) },
};
const payloadOf = (feed: unknown) => {
	const result = toPayload(feed);
	if (!result.ok) throw new Error(result.reason);
	return result.payload;
};
const feedWith = (readable: number, unreadable: number) => ({
	schedule: {
		...schedule,
		events: [
			...schedule.events.slice(0, readable),
			...Array.from({ length: unreadable }, () => null),
		],
	},
});
const ADDRESS = "https://sessions.example/api/sessions";
const ask = (init?: RequestInit) => api.fetch(new Request(ADDRESS, init));

const upstream = spyOn(globalThis, "fetch");
const log = spyOn(console, "error");

beforeEach(() => {
	setSystemTime(new Date("2026-12-27T11:05:00Z"));
	upstream.mockResolvedValue(Response.json(goodFeed));
	log.mockReturnValue(undefined);
});
afterEach(() => {
	setSystemTime();
	upstream.mockReset();
	log.mockReset();
});

const expectBroken = async (reason: string) => {
	const response = await ask();
	expect(response.status).toBe(502);
	expect(Object.fromEntries(response.headers)).toEqual({
		"cache-control": "no-store",
		"content-type": "application/json",
	});
	expect(await response.json()).toEqual({ error: reason });
	expect(log.mock.calls).toEqual([
		[`The sessions could not be loaded: ${reason}`],
	]);
};

describe("the request to the feed", () => {
	it("names nobody and gives up after 45 seconds", async () => {
		const { signal } = new AbortController();
		const timeout = spyOn(AbortSignal, "timeout").mockReturnValue(signal);
		await ask({ headers: { Cookie: "a=b", "User-Agent": "visitor" } });
		expect(timeout.mock.calls).toEqual([[45_000]]);
		expect(upstream.mock.calls).toEqual([
			[
				"https://api.events.ccc.de/congress/2026/schedule.v2.json",
				{ headers: { Accept: "application/json" }, signal },
			],
		]);
		timeout.mockRestore();
	});
});

describe("a request the function does not answer", () => {
	it.each(["?x=1", "?", "?x=1&y=2"])(
		"is one with the query %p",
		async (query) => {
			const response = await api.fetch(new Request(ADDRESS + query));
			expect(response.status).toBe(400);
			expect(Object.fromEntries(response.headers)).toEqual({
				"cache-control": "no-store",
				"content-type": "application/json",
			});
			expect(await response.json()).toEqual({
				error: "the address must not have a query",
			});
			expect(upstream).not.toHaveBeenCalled();
			expect(log).not.toHaveBeenCalled();
		},
	);

	it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
		"is one with the method %p",
		async (method) => {
			const response = await ask({ method });
			expect(response.status).toBe(405);
			expect(Object.fromEntries(response.headers)).toEqual({
				allow: "GET, HEAD",
				"cache-control": "no-store",
				"content-type": "application/json",
			});
			expect(await response.json()).toEqual({
				error: "only GET and HEAD requests are answered",
			});
			expect(upstream).not.toHaveBeenCalled();
			expect(log).not.toHaveBeenCalled();
		},
	);
});

describe("the hosting configuration", () => {
	it("runs the function on Fluid compute", () => {
		expect(config.fluid).toBe(true);
	});

	it("lets the function outlast its wait for the feed", () => {
		expect(config.functions["api/sessions.ts"].maxDuration).toBe(60);
	});

	it("lets browsers keep an asset, or its absence, for an hour", () => {
		const rule = config.headers.find(({ source }) => source === "/assets/(.*)");
		expect(rule?.headers).toEqual([
			{ key: "Cache-Control", value: "public, max-age=3600" },
		]);
	});
});

describe("a readable feed", () => {
	it("is served with headers that let the host cache it", async () => {
		const response = await ask();
		const body = await response.text();
		const hash = new Bun.CryptoHasher("sha256").update(body).digest("hex");
		expect(response.status).toBe(200);
		expect(JSON.parse(body)).toEqual(payloadOf(goodFeed));
		expect(JSON.parse(body).skipped).toEqual([]);
		expect(Object.fromEntries(response.headers)).toEqual({
			"cache-control": "public, max-age=0, must-revalidate",
			"content-type": "application/json; charset=utf-8",
			etag: `"${hash.slice(0, 32)}"`,
			"vercel-cdn-cache-control":
				"max-age=300, stale-while-revalidate=86400, stale-if-error=86400",
			"x-feed-version": schedule.version,
			"x-generated-at": "2026-12-27T11:05:00.000Z",
		});
		expect(log).not.toHaveBeenCalled();
	});

	it("is served to a HEAD request", async () => {
		const response = await ask({ method: "HEAD" });
		expect(response.status).toBe(200);
		expect(upstream).toHaveBeenCalledTimes(1);
	});

	it("is served in full to a visitor who has the same sessions", async () => {
		const first = await ask();
		upstream.mockResolvedValue(Response.json(goodFeed));
		const second = await ask({
			headers: { "If-None-Match": first.headers.get("etag") ?? "" },
		});
		expect(second.status).toBe(200);
		expect(second.headers.get("etag")).toBe(first.headers.get("etag"));
		expect(await second.json()).toEqual(payloadOf(goodFeed));
	});

	it("is served with the list of entries that could not be read", async () => {
		upstream.mockResolvedValue(Response.json(saved));
		const response = await ask();
		const { sessions, skipped } = payloadOf(saved);
		expect(skipped).not.toEqual([]);
		expect(response.status).toBe(200);
		expect(response.headers.get("vercel-cdn-cache-control")).toStartWith(
			"max-age=300",
		);
		expect(await response.json()).toMatchObject({ sessions, skipped });
	});

	it("is served when as many entries are skipped as read", async () => {
		upstream.mockResolvedValue(Response.json(feedWith(3, 3)));
		const response = await ask();
		expect(response.status).toBe(200);
		const { sessions, skipped } = await response.json();
		expect([sessions.length, skipped.length]).toEqual([3, 3]);
	});

	it.each([
		["2026 – Tag 1 ✨~", "2026  Tag 1 ~"],
		["✨", null],
		["", null],
	])(
		"turns the feed version %p into the header %p",
		async (version, header) => {
			upstream.mockResolvedValue(
				Response.json({ schedule: { ...goodFeed.schedule, version } }),
			);
			const { headers } = await ask();
			expect(headers.get("x-feed-version")).toBe(header);
		},
	);
});

describe("a broken feed", () => {
	it("is reported when the feed answers with an error", async () => {
		upstream.mockResolvedValue(Response.json(goodFeed, { status: 500 }));
		await expectBroken("the feed answered with status 500");
	});

	it.each([
		["the feed could not be reached", new TypeError("secret detail")],
		[
			"the feed could not be reached",
			new DOMException("secret detail", "AbortError"),
		],
		[
			"the feed took too long to answer",
			new DOMException("secret detail", "TimeoutError"),
		],
	])("says %p", async (reason, error) => {
		upstream.mockRejectedValue(error);
		await expectBroken(reason);
	});

	it("is reported when the answer stops halfway", async () => {
		const body = new ReadableStream({
			start: (controller) =>
				controller.error(new DOMException("late", "TimeoutError")),
		});
		upstream.mockResolvedValue(new Response(body));
		await expectBroken("the feed took too long to answer");
	});

	it("is reported when the answer is not JSON", async () => {
		upstream.mockResolvedValue(new Response("<h1>secret detail</h1>"));
		await expectBroken("the feed is not valid JSON");
	});

	it("is reported when its shape is unknown", async () => {
		upstream.mockResolvedValue(Response.json({}));
		await expectBroken("unreadable feed: schedule");
	});

	it.each([
		[0, 0],
		[0, 5],
		[1, 40],
		[3, 4],
	])(
		"is reported with %p readable and %p skipped entries",
		async (readable, unreadable) => {
			upstream.mockResolvedValue(Response.json(feedWith(readable, unreadable)));
			await expectBroken("the feed has too few readable sessions");
		},
	);
});
