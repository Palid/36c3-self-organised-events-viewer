import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import { readLastGood, writeLastGood } from "./last-good";

const body = JSON.stringify(sample);
const etag = '"abc"';
const dataAt = new Date("2026-12-27T11:05:00Z");

let stores: Map<string, Map<string, Response>>;

const useCaches = (value: unknown) => {
	Object.defineProperty(globalThis, "caches", { value, configurable: true });
};

const store = (response: Response) => {
	stores.set("sessions-data-v1", new Map([["/api/sessions", response]]));
};

beforeEach(() => {
	stores = new Map();
	useCaches({
		open: async (name: string) => {
			const entries = stores.get(name) ?? new Map<string, Response>();
			stores.set(name, entries);
			return {
				put: async (key: string, response: Response) => {
					entries.set(key, response);
				},
				match: async (key: string) => entries.get(key)?.clone(),
			};
		},
	});
});

afterEach(() => {
	Reflect.deleteProperty(globalThis, "caches");
});

describe("the last good copy", () => {
	it("comes back as it was written", async () => {
		await writeLastGood(body, etag, dataAt);
		expect(await readLastGood()).toEqual({
			payload: sample as never,
			etag,
			dataAt,
		});
	});

	it("is kept under the name the offline cache leaves alone", async () => {
		await writeLastGood(body, etag, dataAt);
		expect([...stores.keys()]).toEqual(["sessions-data-v1"]);
		expect([...(stores.get("sessions-data-v1")?.keys() ?? [])]).toEqual([
			"/api/sessions",
		]);
	});

	it("is replaced by the next one", async () => {
		await writeLastGood(body, etag, dataAt);
		await writeLastGood(body, '"next"', dataAt);
		expect((await readLastGood())?.etag).toBe('"next"');
	});
});

describe("readLastGood", () => {
	const headers = { etag, "x-generated-at": dataAt.toISOString() };

	it("finds nothing on the first visit", async () => {
		expect(await readLastGood()).toBeNull();
	});

	it.each([
		["is not a payload", new Response("{}", { headers })],
		["is not JSON", new Response("<html>", { headers })],
		[
			"has no etag",
			new Response(body, {
				headers: { "x-generated-at": dataAt.toISOString() },
			}),
		],
		["has no time", new Response(body, { headers: { etag } })],
	])("ignores a copy that %s", async (_, response) => {
		store(response);
		expect(await readLastGood()).toBeNull();
	});
});

describe("without storage", () => {
	it.each([
		["is missing", undefined],
		["rejects", { open: () => Promise.reject(new Error("SecurityError")) }],
		[
			"is full or broken",
			{
				open: async () => ({
					put: () => Promise.reject(new Error("QuotaExceededError")),
					match: () => Promise.reject(new Error("UnknownError")),
				}),
			},
		],
	])("carries on when Cache Storage %s", async (_, value) => {
		useCaches(value);
		expect(await writeLastGood(body, etag, dataAt)).toBeUndefined();
		expect(await readLastGood()).toBeNull();
	});
});
