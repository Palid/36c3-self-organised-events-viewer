import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	setSystemTime,
	spyOn,
} from "bun:test";
import { GET } from "../../api/sessions";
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
const ask = (headers: Record<string, string> = {}) =>
	GET(new Request("https://sessions.example/api/sessions", { headers }));

const upstream = spyOn(globalThis, "fetch");

beforeEach(() => {
	setSystemTime(new Date("2026-12-27T11:05:00Z"));
	upstream.mockResolvedValue(Response.json(goodFeed));
});
afterEach(() => {
	setSystemTime();
	upstream.mockReset();
});

const expectBroken = async (reason: string) => {
	const response = await ask();
	expect(response.status).toBe(502);
	expect(Object.fromEntries(response.headers)).toEqual({
		"cache-control": "no-store",
		"content-type": "application/json",
	});
	expect(await response.json()).toEqual({ error: reason });
};

describe("the request to the feed", () => {
	it("names nobody and gives up after 20 seconds", async () => {
		const { signal } = new AbortController();
		const timeout = spyOn(AbortSignal, "timeout").mockReturnValue(signal);
		await ask({ Cookie: "a=b", "User-Agent": "visitor" });
		expect(timeout.mock.calls).toEqual([[20_000]]);
		expect(upstream.mock.calls).toEqual([
			[
				"https://api.events.ccc.de/congress/2026/schedule.v2.json",
				{ headers: { Accept: "application/json" }, signal },
			],
		]);
		timeout.mockRestore();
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

describe("a repeated request", () => {
	it("gets no body when the visitor has the same sessions", async () => {
		const first = await ask();
		upstream.mockResolvedValue(Response.json(goodFeed));
		const second = await ask({
			"If-None-Match": first.headers.get("etag") ?? "",
		});
		expect(second.status).toBe(304);
		expect(await second.text()).toBe("");
		expect(Object.fromEntries(second.headers)).toEqual(
			Object.fromEntries(first.headers),
		);
	});

	it("gets the sessions when the visitor has others", async () => {
		const response = await ask({ "If-None-Match": '"other"' });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual(payloadOf(goodFeed));
	});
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
