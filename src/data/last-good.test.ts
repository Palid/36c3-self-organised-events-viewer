import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	jest,
	spyOn,
} from "bun:test";
import type { Payload } from "../core/types";
import * as wire from "../core/wire";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import {
	type Copy,
	confirmLastGood,
	readLastGood,
	writeLastGood,
	writeLateCopy,
	writeSnapshot as writeSnapshotCopy,
} from "./last-good";

const body = JSON.stringify(sample);
const etag = '"abc"';
const dataAt = new Date("2026-12-27T11:05:00Z");

const schedule = wire.reviveSchedule(sample as Payload);

const writeSnapshot = (
	text: string,
	tag: string,
	time: Date,
	isShown = () => true,
	onLateAnswer = (_: Copy) => {},
) =>
	writeSnapshotCopy(
		{ body: text, schedule, etag: tag, dataAt: time, fromSnapshot: true },
		isShown,
		onLateAnswer,
	);

let stores: Map<string, Map<string, Response>>;
let deleted: string[];

const useCaches = (value: unknown) => {
	Object.defineProperty(globalThis, "caches", { value, configurable: true });
};

const store = (response: Response) => {
	stores.set("sessions-data-v1", new Map([["/api/sessions", response]]));
};

beforeEach(() => {
	stores = new Map();
	deleted = [];
	useCaches({
		open: async (name: string) => {
			const entries = stores.get(name) ?? new Map<string, Response>();
			stores.set(name, entries);
			return {
				put: async (key: string, response: Response) => {
					entries.set(key, response);
				},
				match: async (key: string) => entries.get(key)?.clone(),
				delete: async (key: string) => {
					deleted.push(key);
					return entries.delete(key);
				},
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
			body,
			schedule,
			etag,
			dataAt,
			fromSnapshot: false,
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

it("keeps the newer sessions when an earlier write is slow", async () => {
	const { open } = caches;
	const slow = Promise.withResolvers<void>();
	let opened = 0;
	useCaches({
		open: async (name: string) => {
			opened += 1;
			if (opened === 1) await slow.promise;
			return open(name);
		},
	});
	const first = writeLastGood(body, etag, dataAt);
	const second = writeLastGood(body, '"next"', dataAt);
	await Bun.sleep(0);
	slow.resolve();
	await Promise.all([first, second]);
	expect((await readLastGood())?.etag).toBe('"next"');
});

describe("the confirmed time", () => {
	const later = new Date("2026-12-27T12:10:00Z");
	const written = async () => (await readLastGood())?.dataAt;

	it("replaces the time of the copy without writing the copy again", async () => {
		await writeLastGood(body, etag, dataAt);
		const copy = stores.get("sessions-data-v1")?.get("/api/sessions");
		await confirmLastGood(etag, later);
		expect(await readLastGood()).toEqual({
			body,
			schedule,
			etag,
			dataAt: later,
			fromSnapshot: false,
		});
		expect(stores.get("sessions-data-v1")?.get("/api/sessions")).toBe(
			copy as Response,
		);
		expect([...stores.keys()]).toEqual(["sessions-data-v1"]);
	});

	it("is kept in an entry of its own beside the copy", async () => {
		await writeLastGood(body, etag, dataAt);
		await confirmLastGood(etag, later);
		expect([...(stores.get("sessions-data-v1")?.keys() ?? [])]).toEqual([
			"/api/sessions",
			"/api/sessions/confirmed-at",
		]);
	});

	it("does not count when it is earlier than the copy", async () => {
		await writeLastGood(body, etag, later);
		await confirmLastGood(etag, dataAt);
		expect(await written()).toEqual(later);
	});

	it("does not count for other data", async () => {
		await writeLastGood(body, etag, dataAt);
		await confirmLastGood('"next"', later);
		expect(await written()).toEqual(dataAt);
	});

	it("does not count without a copy", async () => {
		await confirmLastGood(etag, later);
		expect(await readLastGood()).toBeNull();
	});

	it("does not count when it is missing from its entry", async () => {
		await writeLastGood(body, etag, dataAt);
		stores
			.get("sessions-data-v1")
			?.set(
				"/api/sessions/confirmed-at",
				new Response(null, { headers: { etag } }),
			);
		expect(await written()).toEqual(dataAt);
	});

	it("does not count when it cannot be read", async () => {
		await writeLastGood(body, etag, dataAt);
		const copy = stores.get("sessions-data-v1")?.get("/api/sessions");
		useCaches({
			open: async () => ({
				match: async (key: string) => {
					if (key !== "/api/sessions") throw new Error("UnknownError");
					return copy;
				},
			}),
		});
		expect(await written()).toEqual(dataAt);
	});
});

describe("a stored snapshot", () => {
	const earlier = new Date("2026-12-27T10:50:00Z");

	it("comes back with its mark", async () => {
		await writeSnapshot(body, etag, dataAt);
		expect(await readLastGood()).toEqual({
			body,
			schedule,
			etag,
			dataAt,
			fromSnapshot: true,
		});
	});

	it("loses its mark when an answer takes its place", async () => {
		await writeSnapshot(body, etag, dataAt);
		await writeLastGood(body, '"next"', dataAt);
		expect((await readLastGood())?.fromSnapshot).toBe(false);
	});

	it("counts as an answer, with the answer's time, once it is confirmed", async () => {
		await writeSnapshot(body, etag, dataAt);
		await confirmLastGood(etag, earlier);
		expect(await readLastGood()).toMatchObject({
			dataAt: earlier,
			fromSnapshot: false,
		});
	});

	it("never takes the place of an answer", async () => {
		await writeLastGood(body, '"next"', earlier);
		await writeSnapshot(body, etag, dataAt);
		expect((await readLastGood())?.etag).toBe('"next"');
	});

	it("never takes the place of an answer that is still being written", async () => {
		const first = writeLastGood(body, '"next"', earlier);
		await Promise.all([first, writeSnapshot(body, etag, dataAt)]);
		expect((await readLastGood())?.etag).toBe('"next"');
	});

	it("takes the place of an earlier snapshot", async () => {
		await writeSnapshot(body, etag, earlier);
		await writeSnapshot(body, '"next"', dataAt);
		expect((await readLastGood())?.etag).toBe('"next"');
	});

	it("is not written when it is no longer shown", async () => {
		await writeSnapshot(body, etag, dataAt, () => false);
		expect(await readLastGood()).toBeNull();
	});

	it("keeps its mark when other data was confirmed", async () => {
		await confirmLastGood('"next"', earlier);
		await writeSnapshot(body, etag, dataAt);
		expect(await readLastGood()).toMatchObject({ dataAt, fromSnapshot: true });
	});
});

describe("a copy that was read late", () => {
	const at = (ms: number) => new Date(dataAt.getTime() + ms);
	const late = { body, schedule, etag, dataAt, fromSnapshot: false };
	const shown = () => true;

	it.each([
		["nothing", async () => {}],
		["an older answer", () => writeLastGood(body, '"b"', at(-1))],
		["an answer that is as old", () => writeLastGood(body, '"b"', dataAt)],
		["a snapshot that seems newer", () => writeSnapshot(body, '"b"', at(1))],
	])("is written over %s", async (_, prepare) => {
		await prepare();
		await writeLateCopy(late, shown);
		expect(await readLastGood()).toEqual(late);
	});

	it("is not written over a newer answer", async () => {
		await writeLastGood(body, '"b"', at(1));
		await writeLateCopy(late, shown);
		expect((await readLastGood())?.etag).toBe('"b"');
	});

	it("is not written over a newer answer that is still being written", async () => {
		const first = writeLastGood(body, '"b"', at(1));
		await Promise.all([first, writeLateCopy(late, shown)]);
		expect((await readLastGood())?.etag).toBe('"b"');
	});

	it("is not written when it is no longer shown", async () => {
		await writeLateCopy(late, () => false);
		expect(await readLastGood()).toBeNull();
	});
});

describe("readLastGood", () => {
	const headers = { etag, "x-generated-at": dataAt.toISOString() };
	const [session] = sample.sessions;
	const holding = (...sessions: unknown[]) =>
		new Response(JSON.stringify({ ...sample, sessions }), { headers });

	it("finds nothing on the first visit", async () => {
		expect(await readLastGood()).toBeNull();
		expect(deleted).toEqual([]);
	});

	it.each([
		["is not a payload", new Response("{}", { headers })],
		["is not JSON", new Response("<html>", { headers })],
		["holds nothing as a session", holding(null)],
		[
			"holds a session without languages",
			holding({ ...session, languages: undefined }),
		],
		[
			"holds an unreadable date",
			holding(session, { ...session, start: "soon" }),
		],
		[
			"has no etag",
			new Response(body, {
				headers: { "x-generated-at": dataAt.toISOString() },
			}),
		],
		["has no time", new Response(body, { headers: { etag } })],
		[
			"has an unreadable time",
			new Response(body, { headers: { etag, "x-generated-at": "soon" } }),
		],
	])("deletes a copy that %s", async (_, response) => {
		store(response);
		expect(await readLastGood()).toBeNull();
		expect(deleted).toEqual(["/api/sessions"]);
	});

	it("deletes a copy that cannot be turned into a schedule", async () => {
		store(new Response(body, { headers }));
		const reviving = spyOn(wire, "reviveSchedule").mockImplementation(() => {
			throw new TypeError("not an object");
		});
		expect(await readLastGood()).toBeNull();
		reviving.mockRestore();
		expect(deleted).toEqual(["/api/sessions"]);
	});
});

describe("storage that hangs", () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	const settle = async () => {
		for (let i = 0; i < 100; i++) await Promise.resolve();
	};
	const never = () => new Promise(() => {});

	it.each([
		["opening", { open: never }],
		["reading", { open: async () => ({ match: never }) }],
		[
			"deleting a malformed copy",
			{
				open: async () => ({
					match: async () => new Response(),
					delete: never,
				}),
			},
		],
	])("is given up after 2 seconds: %s", async (_, value) => {
		useCaches(value);
		const found = jest.fn();
		readLastGood().then(found);
		await settle();
		jest.advanceTimersByTime(1_999);
		await settle();
		expect(found).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1);
		await settle();
		expect(found.mock.calls).toEqual([[undefined]]);
	});

	const slowReading = async () => {
		const cache = await caches.open("sessions-data-v1");
		useCaches({
			open: async () => ({
				...cache,
				match: async (key: string) => {
					const found = await cache.match(key);
					if (key === "/api/sessions") await Bun.sleep(3_000);
					return found;
				},
			}),
		});
	};
	const pass = async (ms: number) => {
		jest.advanceTimersByTime(ms);
		await settle();
	};

	it("hands over a copy that is read late", async () => {
		await writeLastGood(body, etag, dataAt);
		await slowReading();
		const found = jest.fn();
		const late = jest.fn();
		readLastGood(late).then(found);
		readLastGood();
		await settle();
		await pass(2_000);
		expect(found.mock.calls).toEqual([[undefined]]);
		await pass(999);
		expect(late).not.toHaveBeenCalled();
		await pass(1);
		expect(late.mock.calls).toEqual([
			[{ body, schedule, etag, dataAt, fromSnapshot: false }],
		]);
		expect(found).toHaveBeenCalledTimes(1);
	});

	it("keeps an answer that a slow look before a snapshot finds, and hands it over", async () => {
		await writeLastGood(body, etag, dataAt);
		const { open } = caches;
		await slowReading();
		const late = jest.fn();
		writeSnapshot(body, '"snapshot"', dataAt, () => true, late);
		await settle();
		await pass(2_000);
		expect(late).not.toHaveBeenCalled();
		await pass(1_000);
		expect(late.mock.calls).toEqual([
			[{ body, schedule, etag, dataAt, fromSnapshot: false }],
		]);
		useCaches({ open });
		expect((await readLastGood())?.etag).toBe(etag);
	});

	it.each([
		["nothing", true, '"snapshot"', async () => {}],
		[
			"another snapshot",
			true,
			'"snapshot"',
			() => writeSnapshot(body, etag, dataAt),
		],
		[
			"another snapshot, but this one is no longer shown",
			false,
			etag,
			() => writeSnapshot(body, etag, dataAt),
		],
	])(
		"decides about a snapshot when a slow look ends: %s",
		async (_, shown, kept, prepare) => {
			await prepare();
			const { open } = caches;
			await slowReading();
			const late = jest.fn();
			writeSnapshot(body, '"snapshot"', dataAt, () => shown, late);
			await settle();
			await pass(2_000);
			const entry = () => stores.get("sessions-data-v1")?.get("/api/sessions");
			expect(entry()?.headers.get("etag")).not.toBe('"snapshot"');
			await pass(1_000);
			useCaches({ open });
			expect(await readLastGood()).toMatchObject({
				etag: kept,
				fromSnapshot: true,
			});
			expect(late).not.toHaveBeenCalled();
		},
	);

	it.each([
		["nothing", etag, true, null],
		["an older answer", etag, true, -1],
		["a newer answer", '"b"', true, 1],
		["an older answer, but the copy is no longer shown", '"b"', false, -1],
	])(
		"decides about a late copy when a slow look ends: %s",
		async (_, kept, shown, newer) => {
			if (newer !== null) {
				const time = new Date(dataAt.getTime() + newer);
				await writeLastGood(body, '"b"', time);
			}
			await slowReading();
			const copy = { body, schedule, etag, dataAt, fromSnapshot: false };
			writeLateCopy(copy, () => shown);
			await settle();
			const keptEtag = () =>
				stores
					.get("sessions-data-v1")
					?.get("/api/sessions")
					?.headers.get("etag");
			const before = keptEtag();
			await pass(2_000);
			await pass(999);
			expect(keptEtag()).toBe(before);
			await pass(1);
			expect(keptEtag()).toBe(kept);
		},
	);

	it("writes an answer while the look before a snapshot is pending", async () => {
		await slowReading();
		writeSnapshot(body, '"snapshot"', dataAt);
		await settle();
		await writeLastGood(body, etag, dataAt);
		expect(
			stores.get("sessions-data-v1")?.get("/api/sessions")?.headers.get("etag"),
		).toBe(etag);
		await pass(3_000);
	});

	it("hands over late that there is no copy", async () => {
		await slowReading();
		const late = jest.fn();
		readLastGood(late);
		await settle();
		await pass(2_000);
		expect(late).not.toHaveBeenCalled();
		await pass(1_000);
		expect(late.mock.calls).toEqual([[null]]);
	});

	it("deletes nothing when a damaged copy is read late", async () => {
		store(new Response("{}"));
		const { open } = caches;
		await slowReading();
		const reading = readLastGood();
		await settle();
		await pass(2_000);
		await reading;
		await writeLastGood(body, etag, dataAt);
		await pass(1_000);
		expect(deleted).toEqual([]);
		useCaches({ open });
		expect((await readLastGood())?.etag).toBe(etag);
	});

	it("does not hand over a copy twice when it is read in time", async () => {
		await writeLastGood(body, etag, dataAt);
		const late = jest.fn();
		expect((await readLastGood(late))?.etag).toBe(etag);
		await pass(3_000);
		expect(late).not.toHaveBeenCalled();
	});

	it("leaves no timer behind when it answers in time", async () => {
		await writeLastGood(body, etag, dataAt);
		expect((await readLastGood())?.etag).toBe(etag);
		expect(jest.getTimerCount()).toBe(0);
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
		expect(await confirmLastGood(etag, dataAt)).toBeUndefined();
		expect(await readLastGood()).toBeNull();
	});
});
