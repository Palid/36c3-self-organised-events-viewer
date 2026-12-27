import { afterEach, beforeEach, expect, it, type Mock, spyOn } from "bun:test";
import type { Payload } from "../core/types";
import { reviveSchedule } from "../core/wire";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import { readSnapshot } from "./snapshot";

const snapshot = {
	generatedAt: "2026-12-27T10:40:00.000Z",
	etag: '"abc"',
	feedVersion: "1.0",
	payload: sample,
};

let network: Mock<typeof fetch>;
const read = () => readSnapshot(new AbortController());

beforeEach(() => {
	network = spyOn(globalThis, "fetch");
});
afterEach(() => {
	network.mockRestore();
});

it("holds what the function would have answered", async () => {
	network.mockResolvedValue(Response.json(snapshot));
	expect(await read()).toEqual({
		body: JSON.stringify(sample),
		schedule: reviveSchedule(sample as Payload),
		etag: '"abc"',
		dataAt: new Date("2026-12-27T10:40:00Z"),
		fromSnapshot: true,
	});
	expect(network.mock.calls.map(([path]) => path)).toEqual([
		"/sessions-snapshot.json",
	]);
});

it.each([
	["is missing", new Response(null, { status: 404 })],
	["comes with an error", Response.json(snapshot, { status: 500 })],
	["is cut off", new Response(JSON.stringify(snapshot).slice(0, 1000))],
	["is a page", new Response("<html>")],
	["has another format", Response.json(sample)],
])("is nothing when it %s", async (_, response) => {
	network.mockResolvedValue(response);
	expect(await read()).toBeNull();
});

it("is nothing without a connection", async () => {
	network.mockRejectedValue(new TypeError("Failed to fetch"));
	expect(await read()).toBeNull();
});
