import {
	afterEach,
	beforeEach,
	expect,
	it,
	jest,
	type Mock,
	spyOn,
} from "bun:test";
import { download } from "./download";

const START = new Date("2026-12-27T11:05:00Z");
const LIMIT = 55_000;

let network: Mock<typeof fetch>;
let limit: AbortController;

const settle = async () => {
	for (let i = 0; i < 20; i++) await Promise.resolve();
};
const pass = async (ms: number) => {
	jest.advanceTimersByTime(ms);
	await settle();
};

beforeEach(() => {
	jest.useFakeTimers({ now: START });
	limit = new AbortController();
	network = spyOn(globalThis, "fetch");
});
afterEach(() => {
	network.mockRestore();
	jest.useRealTimers();
});

it("gives the answer, its time and its text", async () => {
	const response = new Response("40C3 – Tag 1");
	network.mockResolvedValue(response);
	const onAnswer = jest.fn();
	expect(await download("/x", limit, { a: "b" }, onAnswer)).toEqual({
		response,
		answeredAt: START.getTime(),
		body: "40C3 – Tag 1",
	});
	expect(network.mock.calls as unknown[]).toEqual([
		["/x", { cache: "no-cache", headers: { a: "b" }, signal: limit.signal }],
	]);
	expect(onAnswer).toHaveBeenCalledTimes(1);
});

it("gives no text for an answer without a body", async () => {
	network.mockResolvedValue(new Response(null, { status: 304 }));
	expect((await download("/x", limit)).body).toBe("");
});

it("reports the answer before its text has arrived, and dates it then", async () => {
	let body: ReadableStreamDefaultController<Uint8Array> | undefined;
	network.mockResolvedValue(
		new Response(
			new ReadableStream<Uint8Array>({
				start: (controller) => {
					body = controller;
				},
			}),
		),
	);
	const onAnswer = jest.fn();
	const downloaded = download("/x", limit, {}, onAnswer);
	await settle();
	expect(onAnswer).toHaveBeenCalledTimes(1);
	for (const piece of ["a", "b", "c"]) {
		await pass(LIMIT - 1);
		body?.enqueue(new TextEncoder().encode(piece));
		await settle();
	}
	expect(limit.signal.aborted).toBe(false);
	body?.close();
	expect(await downloaded).toMatchObject({
		answeredAt: START.getTime(),
		body: "abc",
	});
});

it("aborts after 55 seconds without an answer", async () => {
	network.mockReturnValue(new Promise(() => {}));
	download("/x", limit);
	await pass(LIMIT - 1);
	expect(limit.signal.aborted).toBe(false);
	await pass(1);
	expect(limit.signal.aborted).toBe(true);
});

it("waits as long as it is told for the answer, then 55 seconds for more", async () => {
	const answer = Promise.withResolvers<Response>();
	network.mockReturnValue(answer.promise);
	download("/x", limit, {}, () => {}, 2 * LIMIT);
	await pass(2 * LIMIT - 1);
	expect(limit.signal.aborted).toBe(false);
	answer.resolve(new Response(new ReadableStream()));
	await settle();
	await pass(LIMIT - 1);
	expect(limit.signal.aborted).toBe(false);
	await pass(1);
	expect(limit.signal.aborted).toBe(true);
});

it("starts the 55 seconds again when the answer begins", async () => {
	const answer = Promise.withResolvers<Response>();
	network.mockReturnValue(answer.promise);
	download("/x", limit);
	await pass(LIMIT - 1);
	answer.resolve(new Response(new ReadableStream()));
	await settle();
	await pass(LIMIT - 1);
	expect(limit.signal.aborted).toBe(false);
	await pass(1);
	expect(limit.signal.aborted).toBe(true);
});

it.each([
	["succeeds", () => Promise.resolve(new Response("a"))],
	["fails before the answer", () => Promise.reject(new TypeError("offline"))],
	[
		"fails halfway",
		() =>
			Promise.resolve(
				new Response(
					new ReadableStream({
						start: (controller) => controller.error(new TypeError("dropped")),
					}),
				),
			),
	],
])("leaves no time limit behind when it %s", async (_, answer) => {
	network.mockImplementation(answer as never);
	await download("/x", limit).catch(() => null);
	expect(jest.getTimerCount()).toBe(0);
	await pass(LIMIT);
	expect(limit.signal.aborted).toBe(false);
});
