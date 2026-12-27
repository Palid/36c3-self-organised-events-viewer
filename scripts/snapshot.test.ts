import {
	afterEach,
	beforeEach,
	expect,
	type Mock,
	setSystemTime,
	spyOn,
	test,
} from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isSnapshot } from "../src/core/wire";
import saved from "../src/feed/fixtures/schedule-v2.json";
import { takeSnapshot } from "./snapshot";

const { schedule } = saved;
const feed = {
	schedule: { ...schedule, events: schedule.events.slice(0, 47) },
};
const START = Date.parse("2026-12-27T11:05:00Z");

let dir: string;
let elapsed: number;
let network: Mock<typeof fetch>;
let sleeping: Mock<typeof Bun.sleep>;
let limits: Mock<typeof AbortSignal.timeout>;

const wait = (ms: number) => {
	elapsed += ms;
	setSystemTime(new Date(START + elapsed));
};

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "snapshot-"));
	elapsed = 0;
	wait(0);
	network = spyOn(globalThis, "fetch");
	sleeping = spyOn(Bun, "sleep").mockImplementation((async (ms: number) =>
		wait(ms)) as never);
	limits = spyOn(AbortSignal, "timeout");
});

afterEach(async () => {
	for (const mock of [network, sleeping, limits]) mock.mockRestore();
	setSystemTime();
	await rm(dir, { recursive: true, force: true });
});

test("a feed that answers becomes one file the app accepts", async () => {
	network.mockResolvedValue(Response.json(feed));
	expect(await takeSnapshot(dir)).toStartWith("Snapshot written: ");
	expect(await readdir(dir)).toEqual(["sessions-snapshot.json"]);
	const snapshot = await Bun.file(join(dir, "sessions-snapshot.json")).json();
	expect(isSnapshot(snapshot)).toBe(true);
	expect(snapshot.generatedAt).toBe(new Date(START).toISOString());
	expect(snapshot.feedVersion).toBe(schedule.version);
	expect(network).toHaveBeenCalledTimes(1);
});

test("a feed that recovers is read by a later try", async () => {
	network
		.mockResolvedValueOnce(new Response(null, { status: 404 }))
		.mockResolvedValueOnce(Response.json(feed));
	expect(await takeSnapshot(dir)).toStartWith("Snapshot written: ");
	expect(network).toHaveBeenCalledTimes(2);
});

test("a feed that fails at once gets four tries and leaves no file", async () => {
	network.mockImplementation(
		(async () => new Response(null, { status: 504 })) as never,
	);
	expect(await takeSnapshot(dir)).toBe(
		"No snapshot written: the feed answered with status 504",
	);
	expect(network).toHaveBeenCalledTimes(4);
	expect(elapsed).toBe(100_000);
	expect(await readdir(dir)).toEqual([]);
});

test("a feed that hangs holds the build for 3 minutes at most", async () => {
	network.mockImplementation((async () => {
		wait(limits.mock.lastCall?.[0] ?? 0);
		throw new DOMException("late", "TimeoutError");
	}) as never);
	expect(await takeSnapshot(dir)).toBe(
		"No snapshot written: the feed took too long to answer",
	);
	expect(limits.mock.calls).toEqual([[100_000], [70_000]]);
	expect(elapsed).toBe(180_000);
	expect(await readdir(dir)).toEqual([]);
});

test("a broken feed leaves no file", async () => {
	network.mockImplementation((async () =>
		Response.json({ schedule: { ...schedule, events: [null] } })) as never);
	expect(await takeSnapshot(dir)).toBe(
		"No snapshot written: the feed has too few readable sessions",
	);
	expect(await readdir(dir)).toEqual([]);
});
