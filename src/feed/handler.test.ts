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
import { createSessionsHandler, readFeed } from "./handler";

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
let handle: ReturnType<typeof createSessionsHandler>;
const ask = (init?: RequestInit) => handle(new Request(ADDRESS, init));

const upstream = spyOn(globalThis, "fetch");
const log = spyOn(console, "error");

const START = new Date("2026-12-27T11:05:00Z");
const after = (seconds: number) =>
	setSystemTime(new Date(START.getTime() + seconds * 1000));

beforeEach(() => {
	handle = createSessionsHandler();
	setSystemTime(START);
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
		"retry-after": "60",
	});
	expect(await response.json()).toEqual({ error: reason });
	expect(log.mock.calls).toEqual([
		[`The sessions could not be loaded: ${reason}`],
	]);
};

describe("the request to the feed", () => {
	it("names nobody and gives up after 100 seconds", async () => {
		const { signal } = new AbortController();
		const timeout = spyOn(AbortSignal, "timeout").mockReturnValue(signal);
		await ask({ headers: { Cookie: "a=b", "User-Agent": "visitor" } });
		expect(timeout.mock.calls).toEqual([[100_000]]);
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
			const response = await handle(new Request(ADDRESS + query));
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
	it("serves the handler", async () => {
		const response = await api.fetch(new Request(ADDRESS, { method: "POST" }));
		expect(response.status).toBe(405);
	});

	it("runs the function on Fluid compute", () => {
		expect(config.fluid).toBe(true);
	});

	it("runs the function in Frankfurt, near the feed and the visitors", () => {
		expect(config.regions).toEqual(["fra1"]);
	});

	it("lets the function outlast its wait for the feed", () => {
		expect(config.functions["api/sessions.ts"].maxDuration).toBe(120);
	});

	it("lets browsers keep an asset, or its absence, for an hour", () => {
		const rule = config.headers.find(({ source }) => source === "/assets/(.*)");
		expect(rule?.headers).toEqual([
			{ key: "Cache-Control", value: "public, max-age=3600" },
		]);
	});

	it.each(["/", "/index.html", "/sw.js", "/sessions-snapshot.json"])(
		"lets browsers keep %p only if they check it every time",
		(path) => {
			const rule = config.headers.find(
				({ source }) =>
					source !== "/(.*)" && new RegExp(`^${source}$`).test(path),
			);
			expect(rule?.headers).toEqual([
				{
					key: "Cache-Control",
					value: "public, max-age=0, must-revalidate",
				},
			]);
		},
	);

	it("takes the snapshot after the build and never fails because of it", () => {
		expect(config.buildCommand).toBe(
			"bun run build && (bun run snapshot || true)",
		);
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

	it("has an ETag with two digits for every byte of its hash", async () => {
		const hashes: Buffer[] = [];
		for (const readable of [1, 2, 3, 4, 5, 6]) {
			upstream.mockResolvedValue(Response.json(feedWith(readable, 0)));
			handle = createSessionsHandler();
			const response = await ask();
			const hash = new Bun.CryptoHasher("sha256")
				.update(await response.text())
				.digest()
				.subarray(0, 16);
			expect(response.headers.get("etag")).toBe(`"${hash.toString("hex")}"`);
			hashes.push(hash);
		}
		expect(new Set(hashes.map((hash) => hash.toString("hex"))).size).toBe(6);
		expect(hashes.some((hash) => hash.some((byte) => byte < 0x10))).toBe(true);
	});

	it("is served to a HEAD request", async () => {
		const response = await ask({ method: "HEAD" });
		expect(response.status).toBe(200);
		expect(upstream).toHaveBeenCalledTimes(1);
	});

	it("is served in full to a visitor who has the same sessions", async () => {
		const first = await ask();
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

describe("requests that arrive while the feed is read", () => {
	const askTen = () => Promise.all(Array.from({ length: 10 }, () => ask()));
	const holdFeed = () => {
		const feed = Promise.withResolvers<Response>();
		upstream.mockReturnValue(feed.promise);
		return feed;
	};

	it("share one good answer", async () => {
		const feed = holdFeed();
		const asked = askTen();
		await Bun.sleep(0);
		feed.resolve(Response.json(goodFeed));
		const responses = await asked;
		expect(upstream).toHaveBeenCalledTimes(1);
		const [first, ...others] = await Promise.all(
			responses.map((response) => response.text()),
		);
		expect(JSON.parse(first ?? "")).toEqual(payloadOf(goodFeed));
		expect(others).toEqual(Array.from({ length: 9 }, () => first ?? ""));
	});

	it("share one failure", async () => {
		const feed = holdFeed();
		const asked = askTen();
		await Bun.sleep(0);
		after(15);
		feed.reject(new TypeError("secret detail"));
		const answers = (await asked).map(({ status, headers }) => [
			status,
			headers.get("retry-after"),
		]);
		expect(answers).toEqual(Array.from({ length: 10 }, () => [502, "45"]));
		expect(upstream).toHaveBeenCalledTimes(1);
		expect(log).toHaveBeenCalledTimes(1);
	});

	it("wait for a read that takes longer than the pause", async () => {
		const feed = holdFeed();
		const asked = [ask()];
		for (const seconds of [59, 60, 61, 99]) {
			after(seconds);
			asked.push(ask(), ask({ method: "HEAD" }));
		}
		feed.resolve(Response.json(goodFeed));
		const responses = await Promise.all(asked);
		expect(responses.map(({ status }) => status)).toEqual(Array(9).fill(200));
		expect(upstream).toHaveBeenCalledTimes(1);
	});

	it("share one new read when the pause is over", async () => {
		await ask();
		after(60);
		const feed = holdFeed();
		const asked = askTen();
		await Bun.sleep(0);
		feed.resolve(Response.json(saved));
		const times = (await asked).map(({ headers }) =>
			headers.get("x-generated-at"),
		);
		expect(times).toEqual(Array(10).fill("2026-12-27T11:06:00.000Z"));
		expect(upstream).toHaveBeenCalledTimes(2);
	});

	it("are refused without waiting when they have a query or another method", async () => {
		const feed = holdFeed();
		const asked = ask();
		expect((await handle(new Request(`${ADDRESS}?x=1`))).status).toBe(400);
		expect((await ask({ method: "POST" })).status).toBe(405);
		feed.resolve(Response.json(goodFeed));
		expect((await asked).status).toBe(200);
	});
});

describe("a good answer", () => {
	it("is reused for 60 seconds as it was", async () => {
		const first = await ask();
		upstream.mockResolvedValue(Response.json(saved));
		after(59);
		const reused = await ask();
		expect(upstream).toHaveBeenCalledTimes(1);
		expect(Object.fromEntries(reused.headers)).toEqual(
			Object.fromEntries(first.headers),
		);
		expect(await reused.text()).toBe(await first.text());
	});

	it.each([60, 61])("is read again after %p seconds", async (seconds) => {
		await ask();
		upstream.mockResolvedValue(Response.json(saved));
		after(seconds);
		const next = await ask();
		expect(upstream).toHaveBeenCalledTimes(2);
		expect(next.headers.get("x-generated-at")).toBe(new Date().toISOString());
		expect(await next.json()).toEqual(payloadOf(saved));
	});

	it("is reused for 60 seconds after a slow read", async () => {
		upstream.mockImplementation((async () => {
			after(90);
			return Response.json(goodFeed);
		}) as never);
		await ask();
		after(149);
		await ask();
		expect(upstream).toHaveBeenCalledTimes(1);
		after(150);
		await ask();
		expect(upstream).toHaveBeenCalledTimes(2);
	});

	it("is not read, hashed or written out again while it is reused", async () => {
		await ask();
		const hash = spyOn(crypto.subtle, "digest");
		const write = spyOn(JSON, "stringify");
		await ask();
		await ask({ method: "HEAD" });
		await ask({ headers: { "If-None-Match": '"other"' } });
		expect(hash).not.toHaveBeenCalled();
		expect(write).not.toHaveBeenCalled();
		expect(upstream).toHaveBeenCalledTimes(1);
		hash.mockRestore();
		write.mockRestore();
	});

	it("outlasts a feed that breaks within its 60 seconds", async () => {
		await ask();
		upstream.mockRejectedValue(new TypeError("secret detail"));
		after(59);
		expect((await ask()).status).toBe(200);
		after(61);
		expect((await ask()).status).toBe(502);
	});

	it("is read again when the clock has been set back", async () => {
		await ask();
		after(-3600);
		await ask();
		expect(upstream).toHaveBeenCalledTimes(2);
	});

	it("does not hide a refusal", async () => {
		await ask();
		expect((await handle(new Request(`${ADDRESS}?x=1`))).status).toBe(400);
		expect((await ask({ method: "POST" })).status).toBe(405);
	});
});

describe("after a failure", () => {
	const fail = () => {
		upstream.mockRejectedValue(new TypeError("secret detail"));
		return ask();
	};

	it.each([
		["GET", {}],
		["HEAD", { method: "HEAD" }],
		["conditional", { headers: { "If-None-Match": '"other"' } }],
	])(
		"a %s request gets the same failure without a new read",
		async (_, init) => {
			await fail();
			upstream.mockResolvedValue(Response.json(goodFeed));
			const response = await ask(init);
			expect(response.status).toBe(502);
			expect(Object.fromEntries(response.headers)).toEqual({
				"cache-control": "no-store",
				"content-type": "application/json",
				"retry-after": "60",
			});
			expect(upstream).toHaveBeenCalledTimes(1);
			expect(log).toHaveBeenCalledTimes(1);
		},
	);

	it("says why it failed and how many seconds remain", async () => {
		await fail();
		for (const [seconds, left] of [
			[0.5, "60"],
			[1, "59"],
			[59, "1"],
			[59.999, "1"],
		] as const) {
			after(seconds);
			const response = await ask();
			expect(response.headers.get("retry-after")).toBe(left);
			expect(await response.json()).toEqual({
				error: "the feed could not be reached",
			});
		}
	});

	it("asks the feed again 60 seconds after the failed read began", async () => {
		upstream.mockImplementation((async () => {
			after(40);
			throw new TypeError("secret detail");
		}) as never);
		await ask();
		expect((await ask()).headers.get("retry-after")).toBe("20");
		upstream.mockResolvedValue(Response.json(goodFeed));
		after(60);
		expect((await ask()).status).toBe(200);
		expect(upstream).toHaveBeenCalledTimes(2);
	});

	it("asks the feed again at once when the failed read outlasted the pause", async () => {
		upstream.mockImplementation((async () => {
			after(100);
			throw new DOMException("secret detail", "TimeoutError");
		}) as never);
		expect((await ask()).headers.get("retry-after")).toBe("1");
		upstream.mockResolvedValue(Response.json(goodFeed));
		expect((await ask()).status).toBe(200);
	});

	it("asks the feed again at once when the clock has been set back", async () => {
		await fail();
		after(-3600);
		expect((await ask()).headers.get("retry-after")).toBe("60");
		expect(upstream).toHaveBeenCalledTimes(2);
	});

	it("never asks for a longer wait when the clock is set back meanwhile", async () => {
		upstream.mockImplementation((async () => {
			after(-3600);
			throw new TypeError("secret detail");
		}) as never);
		expect((await ask()).headers.get("retry-after")).toBe("1");
		upstream.mockResolvedValue(Response.json(goodFeed));
		expect((await ask()).status).toBe(200);
	});

	it("waits for the running read when the clock is set back meanwhile", async () => {
		await fail();
		after(60);
		const feed = Promise.withResolvers<Response>();
		upstream.mockReturnValue(feed.promise);
		const first = ask();
		after(30);
		const second = ask();
		feed.resolve(Response.json(goodFeed));
		expect((await first).status).toBe(200);
		expect((await second).status).toBe(200);
		expect(upstream).toHaveBeenCalledTimes(2);
	});

	it.each([
		["an unreadable feed", () => Response.json({})],
		["an error status", () => Response.json({}, { status: 503 })],
		["an answer that is not JSON", () => new Response("<h1>")],
	])("pauses after %s too", async (_, answer) => {
		upstream.mockResolvedValue(answer());
		await ask();
		await ask();
		expect(upstream).toHaveBeenCalledTimes(1);
	});

	it("pauses when the answer cannot be processed", async () => {
		const hash = spyOn(crypto.subtle, "digest").mockRejectedValue(
			new Error("secret detail"),
		);
		await expectBroken("the feed could not be processed");
		expect((await ask()).headers.get("retry-after")).toBe("60");
		expect(upstream).toHaveBeenCalledTimes(1);
		hash.mockRestore();
	});

	it("gives the failure even when there is an older good answer", async () => {
		await ask();
		after(600);
		expect((await fail()).status).toBe(502);
		upstream.mockResolvedValue(Response.json(saved));
		after(615);
		const response = await ask();
		expect(response.status).toBe(502);
		expect(Object.fromEntries(response.headers)).toEqual({
			"cache-control": "no-store",
			"content-type": "application/json",
			"retry-after": "45",
		});
		expect(await response.json()).toEqual({
			error: "the feed could not be reached",
		});
		expect(upstream).toHaveBeenCalledTimes(2);
		expect(log).toHaveBeenCalledTimes(1);

		after(660);
		await ask();
		const next = await ask();
		expect(next.status).toBe(200);
		expect(next.headers.get("x-generated-at")).toBe("2026-12-27T11:16:00.000Z");
		expect(upstream).toHaveBeenCalledTimes(3);
	});
});

describe("readFeed", () => {
	it("gives what the function answers", async () => {
		const version = "2026 – Tag 1";
		const feed = { schedule: { ...goodFeed.schedule, version } };
		upstream.mockImplementation((async () => Response.json(feed)) as never);
		const response = await ask();
		expect(await readFeed(1000)).toEqual({
			generatedAt: response.headers.get("x-generated-at") ?? "",
			etag: response.headers.get("etag") ?? "",
			feedVersion: version,
			payload: await response.json(),
		});
	});

	it("waits as long as it is told", async () => {
		const timeout = spyOn(AbortSignal, "timeout");
		await readFeed(1234);
		expect(timeout.mock.calls).toEqual([[1234]]);
		timeout.mockRestore();
	});

	it("gives the reason for a failure and leaves the log to its caller", async () => {
		upstream.mockResolvedValue(Response.json({}, { status: 504 }));
		expect(await readFeed(1000)).toBe("the feed answered with status 504");
		expect(log).not.toHaveBeenCalled();
	});
});
