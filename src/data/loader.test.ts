import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	jest,
	type Mock,
	spyOn,
} from "bun:test";
import type { DataProblem, Payload, Snapshot } from "../core/types";
import * as wire from "../core/wire";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import { dataStatus, schedule } from "../state/store";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const LIMIT = 55 * SECOND;
const ANSWER_LIMIT = 110 * SECOND;
const START = new Date("2026-12-27T11:05:00Z");

const payload = sample as Payload;
const partial: Payload = {
	...payload,
	skipped: [{ label: "Broken entry", reason: "no start time" }],
};

type Reply = (signal: AbortSignal) => Response | Promise<Response>;

const ago = (ms: number) => new Date(Date.now() - ms);

const good =
	(
		etag: string,
		{ data = payload, age = 0 }: { data?: Payload; age?: number } = {},
	): Reply =>
	() =>
		new Response(JSON.stringify(data), {
			headers: { etag, "x-generated-at": ago(age).toISOString() },
		});
const answered = (from: Reply) =>
	from(new AbortController().signal) as Response;
const untilAborted: Reply = (signal) =>
	new Promise((_, reject) => {
		signal.addEventListener("abort", () => reject(signal.reason));
	});
const offline: Reply = () => Promise.reject(new TypeError("Failed to fetch"));
const challenge: Reply = () =>
	new Response("<html>", {
		status: 429,
		headers: { "x-vercel-mitigated": "challenge" },
	});
const broken: Reply = () =>
	new Response('{"error":"upstream"}', { status: 502 });
const invalid: Reply = () => new Response('{"version":1}');
const unchanged =
	(headers: Record<string, string> = {}): Reply =>
	() =>
		new Response(null, { status: 304, headers });
const missing: Reply = () => new Response(null, { status: 404 });

const taken =
	(age: number, changes: Partial<Snapshot> = {}): Reply =>
	() =>
		new Response(
			JSON.stringify({
				generatedAt: ago(age).toISOString(),
				etag: '"s"',
				feedVersion: "1.0",
				payload,
				...changes,
			}),
		);

const holding =
	(...sessions: unknown[]): Reply =>
	() =>
		new Response(JSON.stringify({ ...payload, sessions }), {
			headers: { etag: '"x"', "x-generated-at": START.toISOString() },
		});

const later = () => {
	const { promise, resolve, reject } = Promise.withResolvers<Response>();
	const waiting: Reply = (signal) => {
		signal.addEventListener("abort", () => reject(signal.reason));
		return promise;
	};
	return {
		waiting,
		answer: async (next: Reply) => {
			resolve(answered(next));
			await settle();
		},
		fail: async () => {
			reject(new TypeError("Failed to fetch"));
			await settle();
		},
	};
};

const shownAs = (problem: DataProblem | null, age = HOUR) => ({
	phase: "ready" as const,
	dataAt: ago(age),
	problem,
});

const PROBLEMS: [string, Reply, DataProblem][] = [
	["the network is gone", offline, "offline"],
	[
		"the connection drops halfway",
		() =>
			new Response(
				new ReadableStream({
					start: (controller) => controller.error(new TypeError("dropped")),
				}),
			),
		"offline",
	],
	["the firewall answers 429", challenge, "challenged"],
	[
		"a 429 has no firewall header",
		() => new Response(null, { status: 429 }),
		"challenged",
	],
	[
		"the firewall answers with another status",
		() =>
			new Response("{}", {
				status: 403,
				headers: { "x-vercel-mitigated": "deny" },
			}),
		"challenged",
	],
	["a page comes back", () => new Response("<html>"), "challenged"],
	["the server has no data", broken, "failed"],
	["the JSON is something else", invalid, "invalid"],
	["a session is nothing", holding(null), "invalid"],
	[
		"a session has no languages",
		holding({ ...payload.sessions[0], languages: undefined }),
		"invalid",
	],
	[
		"a session has an unreadable date",
		holding(payload.sessions[0], { ...payload.sessions[1], start: "soon" }),
		"invalid",
	],
];

let loader: typeof import("./loader");
let copies = 0;
let fetching: Mock<(...args: unknown[]) => Promise<Response>>;
let askingSnapshot: Mock<(...args: unknown[]) => Promise<Response>>;
let network: Mock<typeof fetch>;
let reply: Reply;
let snapshotReply: Reply;
let page: EventTarget & { visibilityState: string };
let device: EventTarget;
let stored: Map<string, Response>;
let session: Map<string, string>;
let reload: Mock<() => void>;
let restore: (() => void)[];

const replace = (name: string, value: unknown) => {
	const before = Object.getOwnPropertyDescriptor(globalThis, name);
	Object.defineProperty(globalThis, name, {
		value,
		configurable: true,
		writable: true,
	});
	restore.push(() => {
		if (before) Object.defineProperty(globalThis, name, before);
		else Reflect.deleteProperty(globalThis, name);
	});
};

const hangReading = async () => {
	const cache = await caches.open("");
	replace("caches", {
		open: async () => ({ ...cache, match: () => new Promise(() => {}) }),
	});
};

const slowReading = async (seconds: number) => {
	const cache = await caches.open("");
	replace("caches", {
		open: async () => ({
			...cache,
			match: async (key: string) => {
				const found = await cache.match(key);
				if (key === "/api/sessions") await Bun.sleep(seconds * SECOND);
				return found;
			},
		}),
	});
};

const settle = async () => {
	for (let i = 0; i < 100; i++) await Promise.resolve();
};
const pass = async (ms: number) => {
	jest.advanceTimersByTime(ms);
	await settle();
};
const passChecks = async () => {
	for (const pause of [5, 15, 40]) await pass(pause * SECOND);
};
const start = async (first: Reply) => {
	reply = first;
	loader.startData();
	await settle();
};
const reopen = async (first: Reply) => {
	loader = await import(`./loader?copy=${copies++}`);
	schedule.value = null;
	dataStatus.value = { phase: "loading", dataAt: null, problem: null };
	await start(first);
};
const refresh = async (next: Reply) => {
	reply = next;
	const done = loader.refreshData();
	await settle();
	return done;
};
const refreshLater = async (next: Reply) => {
	reply = next;
	loader.refreshData();
	await settle();
};
const show = async (visibilityState: string) => {
	page.visibilityState = visibilityState;
	page.dispatchEvent(new Event("visibilitychange"));
	await settle();
};
const keepCopy = (etag: string, age: number) => {
	stored.set("/api/sessions", answered(good(etag, { age })));
};
const sentTag = () => {
	const [, options] = fetching.mock.lastCall as [string, RequestInit];
	return new Headers(options.headers).get("if-none-match");
};
const keptTime = () =>
	stored.get("/api/sessions")?.headers.get("x-generated-at");
const confirmedTime = () =>
	stored.get("/api/sessions/confirmed-at")?.headers.get("x-generated-at");
const keptEtag = () => stored.get("/api/sessions")?.headers.get("etag");
const keepSnapshot = (age: number) => {
	stored.set(
		"/api/sessions",
		new Response(JSON.stringify(partial), {
			headers: {
				etag: '"t"',
				"x-generated-at": ago(age).toISOString(),
				"x-snapshot": "1",
			},
		}),
	);
};

beforeEach(async () => {
	restore = [];
	jest.useFakeTimers({ now: START });
	schedule.value = null;
	dataStatus.value = { phase: "loading", dataAt: null, problem: null };

	stored = new Map();
	replace("caches", {
		open: async () => ({
			put: async (key: string, response: Response) => {
				stored.set(key, response);
			},
			match: async (key: string) => stored.get(key)?.clone(),
			delete: async (key: string) => stored.delete(key),
		}),
	});
	session = new Map();
	replace("sessionStorage", {
		getItem: (key: string) => session.get(key) ?? null,
		setItem: (key: string, value: string) => session.set(key, value),
	});
	page = Object.assign(new EventTarget(), { visibilityState: "visible" });
	replace("document", page);
	device = new EventTarget();
	replace("window", device);
	reload = jest.fn();
	replace("location", { reload });
	snapshotReply = missing;
	const answering = (choose: () => Reply) =>
		jest.fn(async (_: unknown, options: unknown) =>
			choose()((options as { signal: AbortSignal }).signal),
		) as never;
	fetching = answering(() => reply);
	askingSnapshot = answering(() => snapshotReply);
	network = spyOn(globalThis, "fetch").mockImplementation(((
		path: string,
		options: unknown,
	) =>
		(path === "/api/sessions" ? fetching : askingSnapshot)(
			path,
			options,
		)) as never) as never;

	// The loader remembers what it applied, so every test gets a new one.
	loader = await import(`./loader?copy=${copies++}`);
});

afterEach(() => {
	network.mockRestore();
	jest.useRealTimers();
	for (const undo of restore) undo();
});

describe("startData", () => {
	it("loads the sessions on the first visit and keeps a copy", async () => {
		await start(good('"a"'));
		expect(fetching.mock.calls).toEqual([
			[
				"/api/sessions",
				{ cache: "no-cache", headers: {}, signal: expect.any(AbortSignal) },
			],
		]);
		expect(schedule.value).toEqual(wire.reviveSchedule(payload));
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: START,
			problem: null,
		});
		expect(keptEtag()).toBe('"a"');
		expect(await stored.get("/api/sessions")?.json()).toEqual(sample);
		expect(keptTime()).toBe(START.toISOString());
		expect(confirmedTime()).toBe(START.toISOString());
	});

	it("shows the last good copy before the answer arrives", async () => {
		keepCopy('"a"', 30 * MINUTE);
		await start(() => new Promise(() => {}));
		expect(schedule.value).toEqual(wire.reviveSchedule(payload));
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: ago(30 * MINUTE),
			problem: null,
		});
		expect(fetching).toHaveBeenCalledTimes(1);
	});

	it("confirms the copy without writing it again when the server has the same data", async () => {
		keepCopy('"a"', 30 * MINUTE);
		const copy = stored.get("/api/sessions");
		const shown: unknown[] = [];
		const stop = schedule.subscribe((value) => shown.push(value));
		await start(good('"a"'));
		stop();
		expect(shown).toHaveLength(2);
		expect(stored.get("/api/sessions")).toBe(copy as Response);
		expect(confirmedTime()).toBe(START.toISOString());
		expect(dataStatus.value.dataAt).toEqual(START);
	});

	it.each([
		["nothing as a session", holding(null)],
		[
			"a session without languages",
			holding({ ...payload.sessions[0], languages: undefined }),
		],
		["an unreadable date", holding({ ...payload.sessions[0], start: "soon" })],
	])("loads the sessions when the copy holds %s", async (_, copy) => {
		stored.set("/api/sessions", answered(copy));
		await start(good('"x"'));
		expect(schedule.value).toEqual(wire.reviveSchedule(payload));
		expect(dataStatus.value.problem).toBeNull();
		expect(await stored.get("/api/sessions")?.json()).toEqual(sample);
	});

	it("deletes a malformed copy although the answer never comes", async () => {
		stored.set("/api/sessions", answered(holding(null)));
		await start(offline);
		expect(stored.size).toBe(0);
		expect(dataStatus.value.phase).toBe("failed");
	});

	it("goes on when showing the copy fails", async () => {
		keepCopy('"a"', MINUTE);
		const stop = schedule.subscribe((value) => {
			if (value !== null) throw new Error("cannot be shown");
		});
		const reported = jest.fn();
		replace("reportError", reported);
		await start(offline);
		stop();
		expect(reported).toHaveBeenCalledTimes(1);
		expect(fetching).toHaveBeenCalledTimes(1);
		reply = good('"b"');
		device.dispatchEvent(new Event("online"));
		await settle();
		expect(dataStatus.value.problem).toBeNull();
		await pass(5 * MINUTE);
		expect(fetching).toHaveBeenCalledTimes(3);
	});

	it("loads the sessions when reading the copy never ends", async () => {
		await hangReading();
		await start(good('"a"'));
		expect(fetching).not.toHaveBeenCalled();
		await pass(2 * SECOND);
		expect(fetching).toHaveBeenCalledTimes(1);
		expect(dataStatus.value.phase).toBe("ready");
	});

	it("shows every answer while writing the copy hangs", async () => {
		const writing = Promise.withResolvers<void>();
		const { open } = caches;
		replace("caches", {
			open: async (name: string) =>
				Object.assign(await open(name), { put: () => writing.promise }),
		});
		await start(good('"a"'));
		expect(dataStatus.value.phase).toBe("ready");
		await refresh(good('"b"', { data: partial }));
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(fetching).toHaveBeenCalledTimes(2);
		writing.resolve();
		await settle();
	});

	it("loads the sessions when storage is unavailable", async () => {
		replace("caches", undefined);
		await start(good('"a"'));
		expect(schedule.value).not.toBeNull();
		expect(dataStatus.value.phase).toBe("ready");
	});
});

describe("an answer", () => {
	it("with unreadable entries is shown and kept", async () => {
		await start(good('"a"', { data: partial }));
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(dataStatus.value.problem).toBeNull();
		expect(keptEtag()).toBe('"a"');
	});

	it("with new data replaces the old", async () => {
		await start(good('"a"'));
		await refresh(good('"b"', { data: partial }));
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(keptEtag()).toBe('"b"');
	});

	it("with the same data changes only its time", async () => {
		await start(good('"a"'));
		const before = schedule.value;
		await pass(MINUTE);
		await refresh(good('"a"'));
		expect(schedule.value).toBe(before);
		expect(dataStatus.value.dataAt).toEqual(new Date(Date.now()));
	});

	it("without an etag is always applied", async () => {
		const plain =
			(data: Payload): Reply =>
			() =>
				new Response(JSON.stringify(data));
		await start(plain(payload));
		expect(schedule.value?.skipped).toEqual([]);
		await refresh(plain(partial));
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(keptEtag()).toBe("");
	});

	it.each([
		["no time", {}],
		["an unreadable time", { "x-generated-at": "soon" }],
	])("with %s counts as made now", async (_, headers) => {
		await start(() => new Response(JSON.stringify(payload), { headers }));
		expect(dataStatus.value.dataAt).toEqual(START);
	});
});

describe("an answer older than the data on screen", () => {
	const older = (age: number) => good('"b"', { data: partial, age });

	it.each(PROBLEMS)("changes only the problem: %s", async (_, problem) => {
		await start(good('"a"'));
		await refresh(problem);
		const before = schedule.value;
		await refresh(older(1));
		expect(schedule.value).toBe(before);
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: START,
			problem: null,
		});
		expect(keptEtag()).toBe('"a"');
		expect(confirmedTime()).toBe(START.toISOString());
		await pass(5 * SECOND);
		expect(fetching).toHaveBeenCalledTimes(3);
	});

	it("is a failure when the data on screen is over 10 minutes old", async () => {
		await start(good('"a"'));
		await refresh(offline);
		await pass(10 * MINUTE + 1);
		await refreshLater(older(20 * MINUTE));
		await passChecks();
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: START,
			problem: "failed",
		});
	});

	it("does not replace a newer stored copy", async () => {
		keepCopy('"a"', MINUTE);
		await start(older(MINUTE + 1));
		expect(schedule.value?.skipped).toEqual([]);
		expect(dataStatus.value.dataAt).toEqual(ago(MINUTE));
		expect(keptEtag()).toBe('"a"');
	});

	it("is applied when it is exactly as old", async () => {
		await start(good('"a"'));
		await refresh(older(0));
		expect(schedule.value?.skipped).toEqual(partial.skipped);
	});

	it("is followed by the second check when it is over 10 minutes old", async () => {
		await start(good('"a"'));
		const before = schedule.value;
		await refreshLater(older(20 * MINUTE));
		expect(schedule.value).toBe(before);
		reply = older(0);
		await pass(5 * SECOND);
		expect(fetching).toHaveBeenCalledTimes(3);
		expect(schedule.value?.skipped).toEqual(partial.skipped);
	});

	it("clears the problem when all of them are older", async () => {
		await start(good('"a"'));
		const status = dataStatus.value;
		await refresh(offline);
		await refreshLater(older(20 * MINUTE));
		await passChecks();
		expect(fetching).toHaveBeenCalledTimes(6);
		expect(dataStatus.value).toEqual(status);
	});
});

describe("a stalled connection", () => {
	const STALLS: [string, Reply, number][] = [
		["before the answer", untilAborted, 110],
		[
			"halfway through the answer",
			(signal) =>
				new Response(
					new ReadableStream({
						start: (controller) => {
							signal.addEventListener("abort", () =>
								controller.error(signal.reason),
							);
						},
					}),
				),
			55,
		],
	];

	it.each(STALLS)(
		"%s is a failure when its time is up",
		async (_, stalled, seconds) => {
			await start(stalled);
			await pass(seconds * SECOND - 1);
			expect(dataStatus.value.phase).toBe("loading");
			await pass(1);
			expect(dataStatus.value).toEqual({
				phase: "failed",
				dataAt: null,
				problem: "failed",
			});
			reply = good('"a"');
			loader.retryData();
			await settle();
			expect(fetching).toHaveBeenCalledTimes(2);
			expect(dataStatus.value.phase).toBe("ready");
			expect(dataStatus.value.problem).toBeNull();
		},
	);

	it("keeps good data", async () => {
		await start(good('"a"'));
		const before = schedule.value;
		await refreshLater(untilAborted);
		await pass(ANSWER_LIMIT);
		expect(schedule.value).toBe(before);
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: START,
			problem: "failed",
		});
	});
});

describe("a slow answer", () => {
	it("is shown even when it takes as long as the function may wait", async () => {
		await start(
			(signal) =>
				new Promise((resolve, reject) => {
					signal.addEventListener("abort", () => reject(signal.reason));
					setTimeout(() => resolve(answered(good('"a"'))), 100 * SECOND);
				}),
		);
		await pass(100 * SECOND);
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: ago(0),
			problem: null,
		});
		expect(fetching).toHaveBeenCalledTimes(1);
	});
});

describe("a slow download", () => {
	let body: ReadableStreamDefaultController<Uint8Array>;
	const bytes = new TextEncoder().encode(JSON.stringify(payload));
	const third = Math.ceil(bytes.length / 3);
	const slow: Reply = (signal) =>
		new Promise((resolve) => {
			setTimeout(() => {
				const stream = new ReadableStream<Uint8Array>({
					start: (controller) => {
						body = controller;
						signal.addEventListener("abort", () =>
							controller.error(signal.reason),
						);
					},
				});
				resolve(new Response(stream, { headers: { etag: '"a"' } }));
			}, 20 * SECOND);
		});

	it("may take longer than 55 seconds while data keeps arriving", async () => {
		await start(slow);
		await pass(20 * SECOND);
		for (const piece of [0, 1, 2]) {
			await pass(LIMIT - 1);
			body.enqueue(bytes.slice(piece * third, (piece + 1) * third));
			await settle();
		}
		await pass(LIMIT - 1);
		expect(dataStatus.value.phase).toBe("loading");
		body.close();
		await settle();
		expect(schedule.value).toEqual(wire.reviveSchedule(payload));
		expect(dataStatus.value.problem).toBeNull();
	});

	it("is a failure when it pauses for 55 seconds", async () => {
		await start(slow);
		await pass(20 * SECOND);
		body.enqueue(bytes.slice(0, third));
		await settle();
		await pass(LIMIT - 1);
		expect(dataStatus.value.phase).toBe("loading");
		await pass(1);
		expect(dataStatus.value.phase).toBe("failed");
		expect(dataStatus.value.problem).toBe("failed");
	});
});

describe("a problem", () => {
	it.each(PROBLEMS)("without data: %s", async (_, answer, problem) => {
		await start(answer);
		expect(schedule.value).toBeNull();
		expect(dataStatus.value).toEqual({
			phase: "failed",
			dataAt: null,
			problem,
		});
		expect(stored.size).toBe(0);
	});

	it.each(PROBLEMS)("keeps good data: %s", async (_, answer, problem) => {
		await start(good('"a"'));
		const before = schedule.value;
		await pass(MINUTE);
		await refresh(answer);
		expect(schedule.value).toBe(before);
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: START,
			problem,
		});
		expect(keptEtag()).toBe('"a"');
	});

	it("is reported when the sessions cannot be turned into a schedule", async () => {
		await start(offline);
		const reviving = spyOn(wire, "reviveSchedule").mockImplementation(() => {
			throw new TypeError("not an object");
		});
		await refresh(good('"a"'));
		reviving.mockRestore();
		expect(dataStatus.value).toEqual({
			phase: "failed",
			dataAt: null,
			problem: "invalid",
		});
	});

	it("goes away with the next good answer", async () => {
		await start(offline);
		await refresh(good('"a"'));
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: START,
			problem: null,
		});
	});
});

describe("old data from the server", () => {
	const old = good('"a"', { age: 10 * MINUTE + 1 });

	it("is accepted up to 10 minutes", async () => {
		await start(good('"a"', { age: 10 * MINUTE }));
		await pass(5 * SECOND);
		expect(fetching).toHaveBeenCalledTimes(1);
		expect(dataStatus.value.problem).toBeNull();
	});

	it("is shown while it is checked again after 5, 20 and 60 seconds", async () => {
		await start(old);
		const shown = {
			phase: "ready" as const,
			dataAt: ago(10 * MINUTE + 1),
			problem: null,
		};
		let checks = 1;
		for (const pause of [5, 15, 40]) {
			await pass(pause * SECOND - 1);
			expect(fetching).toHaveBeenCalledTimes(checks);
			expect(dataStatus.value).toEqual(shown);
			reply = good('"a"', { age: Date.now() + 1 - shown.dataAt.getTime() });
			await pass(1);
			checks += 1;
			expect(fetching).toHaveBeenCalledTimes(checks);
		}
		expect(dataStatus.value.phase).toBe("ready");
		expect(dataStatus.value.problem).toBe("failed");
		await pass(MINUTE);
		expect(fetching).toHaveBeenCalledTimes(4);
	});

	it.each([1, 2, 3])(
		"is replaced by the first fresh answer: check %i",
		async (fresh) => {
			await start(old);
			const pauses = [5, 15, 40].slice(0, fresh);
			for (const [index, pause] of pauses.entries()) {
				if (index === fresh - 1) reply = good('"b"', { data: partial });
				await pass(pause * SECOND);
			}
			expect(schedule.value?.skipped).toEqual(partial.skipped);
			expect(dataStatus.value.problem).toBeNull();
			await pass(MINUTE);
			expect(fetching).toHaveBeenCalledTimes(1 + fresh);
		},
	);

	it("is replaced by newer data that is old too", async () => {
		await start(good('"a"', { age: 60 * MINUTE }));
		reply = good('"b"', { data: partial, age: 30 * MINUTE });
		await pass(5 * SECOND);
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(dataStatus.value.dataAt).toEqual(ago(30 * MINUTE));
	});

	it("reports what goes wrong with a later check and stops", async () => {
		await start(old);
		reply = offline;
		await pass(5 * SECOND);
		expect(dataStatus.value.problem).toBe("offline");
		expect(schedule.value).not.toBeNull();
		await pass(MINUTE);
		expect(fetching).toHaveBeenCalledTimes(2);
	});
});

describe("the age of an answer", () => {
	const dated =
		(headers: Record<string, string>): Reply =>
		() =>
			new Response(JSON.stringify(payload), { headers });
	const generated = (ms: number) => ago(ms).toISOString();
	const date = (ms: number) => ago(ms).toUTCString();

	it("is the Age header, although Date is when the copy was made", async () => {
		await start(
			dated({
				age: "10800",
				date: date(3 * HOUR),
				"x-generated-at": generated(3 * HOUR),
			}),
		);
		expect(dataStatus.value.dataAt).toEqual(ago(3 * HOUR));
		await passChecks();
		expect(fetching).toHaveBeenCalledTimes(4);
		expect(dataStatus.value.problem).toBe("failed");
	});

	it.each([
		["fast", HOUR],
		["slow", -HOUR],
	])(
		"is the Age header, whatever the device clock says: %s",
		async (_, ahead) => {
			await start(
				dated({
					age: "600",
					date: date(ahead),
					"x-generated-at": generated(ahead + 10 * MINUTE),
				}),
			);
			expect(dataStatus.value).toEqual({
				phase: "ready",
				dataAt: ago(10 * MINUTE),
				problem: null,
			});
		},
	);

	it.each([
		["fast", HOUR],
		["slow", -HOUR],
	])("is Date minus the generation time without Age: %s", async (_, ahead) => {
		await start(
			dated({
				date: date(ahead),
				"x-generated-at": generated(ahead + 10 * MINUTE),
			}),
		);
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: ago(10 * MINUTE),
			problem: null,
		});
	});

	it("uses the device clock without a readable Date", async () => {
		await start(
			dated({ date: "soon", "x-generated-at": generated(10 * MINUTE) }),
		);
		expect(dataStatus.value.dataAt).toEqual(ago(10 * MINUTE));
	});

	it("is never negative", async () => {
		await start(dated({ "x-generated-at": generated(-HOUR) }));
		expect(dataStatus.value.dataAt).toEqual(START);
	});

	it("is nothing when only Date is known", async () => {
		await start(dated({ date: date(HOUR) }));
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: START,
			problem: null,
		});
	});
});

describe("an unchanged answer", () => {
	it("is asked for with the tag exactly as it came", async () => {
		await start(good('W/"a"'));
		await refresh(unchanged());
		expect(sentTag()).toBe('W/"a"');
	});

	it("is asked for with the tag of the stored copy", async () => {
		keepCopy('W/"a"', 30 * MINUTE);
		await start(unchanged({ age: "60" }));
		expect(sentTag()).toBe('W/"a"');
		expect(schedule.value).toEqual(wire.reviveSchedule(payload));
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: ago(MINUTE),
			problem: null,
		});
		expect(confirmedTime()).toBe(ago(MINUTE).toISOString());
	});

	it("is asked for even when showing the copy starts the refresh", async () => {
		keepCopy('"a"', 30 * MINUTE);
		const stop = schedule.subscribe((value) => {
			if (value !== null) loader.refreshData();
		});
		await start(unchanged());
		stop();
		expect(fetching).toHaveBeenCalledTimes(1);
		expect(sentTag()).toBe('"a"');
	});

	it("confirms the data without a generation time and clears the notice", async () => {
		await start(good('"a"'));
		const before = schedule.value;
		await pass(15 * MINUTE);
		await refresh(offline);
		await refresh(
			unchanged({ age: "7", date: START.toUTCString(), etag: '"a"' }),
		);
		expect(schedule.value).toBe(before);
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: ago(7 * SECOND),
			problem: null,
		});
		expect(confirmedTime()).toBe(ago(7 * SECOND).toISOString());
		expect(keptTime()).toBe(START.toISOString());
	});

	it("is checked again when it is old", async () => {
		await start(good('"a"', { age: 30 * MINUTE }));
		reply = unchanged({ age: "2000" });
		await passChecks();
		expect(fetching).toHaveBeenCalledTimes(4);
		expect(dataStatus.value.problem).toBe("failed");
		await refresh(unchanged({ age: "0" }));
		expect(dataStatus.value.problem).toBeNull();
	});

	it.each([
		['"a"', 'W/"a"'],
		['W/"a"', '"a"'],
	])("may come whole, tagged %s and then %s", async (first, second) => {
		await start(good(first));
		const before = schedule.value;
		await pass(MINUTE);
		await refresh(good(second));
		expect(schedule.value).toBe(before);
		expect(keptEtag()).toBe(first);
		expect(keptTime()).toBe(START.toISOString());
		expect(confirmedTime()).toBe(ago(0).toISOString());
	});

	it("is a failure when there is nothing it could confirm", async () => {
		await start(unchanged());
		expect(dataStatus.value).toEqual({
			phase: "failed",
			dataAt: null,
			problem: "failed",
		});
	});
});

describe("a device clock that has been set back", () => {
	it("does not keep newer data out", async () => {
		keepCopy('"a"', -60 * MINUTE);
		await start(good('"b"', { data: partial, age: MINUTE }));
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(dataStatus.value.dataAt).toEqual(ago(MINUTE));
	});

	it("keeps the data when its time is exactly now", async () => {
		keepCopy('"a"', 0);
		await start(good('"b"', { data: partial, age: MINUTE }));
		expect(schedule.value?.skipped).toEqual([]);
	});
});

describe("refreshing", () => {
	it("never runs twice at once", async () => {
		let answer = (_: Response) => {};
		reply = () =>
			new Promise((resolve) => {
				answer = resolve;
			});
		const first = loader.refreshData();
		expect(loader.refreshData()).toBe(first);
		expect(fetching).toHaveBeenCalledTimes(1);
		answer(answered(good('"a"')));
		await settle();
		await first;
		await refresh(good('"a"'));
		expect(fetching).toHaveBeenCalledTimes(2);
	});

	it("happens every 5 minutes while the page is visible", async () => {
		await start(good('"a"'));
		await pass(5 * MINUTE - 1);
		expect(fetching).toHaveBeenCalledTimes(1);
		await pass(1);
		expect(fetching).toHaveBeenCalledTimes(2);
		await pass(5 * MINUTE);
		expect(fetching).toHaveBeenCalledTimes(3);
		await show("hidden");
		await pass(5 * MINUTE);
		expect(fetching).toHaveBeenCalledTimes(3);
	});

	it("happens on return when the last attempt is older than a minute", async () => {
		await start(good('"a"'));
		await pass(MINUTE);
		await show("visible");
		expect(fetching).toHaveBeenCalledTimes(1);
		await pass(1);
		await show("hidden");
		expect(fetching).toHaveBeenCalledTimes(1);
		await show("visible");
		expect(fetching).toHaveBeenCalledTimes(2);
	});

	it("happens when the connection comes back", async () => {
		await start(offline);
		reply = good('"a"');
		device.dispatchEvent(new Event("online"));
		await settle();
		expect(dataStatus.value.problem).toBeNull();
	});
});

function refuse(): never {
	throw new Error("SecurityError");
}
const UNUSABLE: [string, Partial<Storage>][] = [
	["read", { getItem: refuse }],
	["written", { getItem: () => null, setItem: refuse }],
];

describe("a challenged page", () => {
	it("reloads on return when it has no data", async () => {
		await start(challenge);
		await show("hidden");
		expect(reload).not.toHaveBeenCalled();
		await show("visible");
		expect(reload).toHaveBeenCalledTimes(1);
		expect(session.get("sessions-reload-at")).toBe(String(START.getTime()));
		expect(fetching).toHaveBeenCalledTimes(1);
	});

	it("reloads on return only when its data is older than 10 minutes", async () => {
		await start(good('"a"'));
		await refresh(challenge);
		page.visibilityState = "hidden";
		await pass(10 * MINUTE);
		await show("visible");
		expect(reload).not.toHaveBeenCalled();
		expect(fetching).toHaveBeenCalledTimes(3);
		await pass(1);
		await show("visible");
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it("reloads at most once in 10 minutes, also across page loads", async () => {
		session.set("sessions-reload-at", String(START.getTime()));
		await start(challenge);
		page.visibilityState = "hidden";
		await pass(10 * MINUTE - 1);
		await show("visible");
		expect(reload).not.toHaveBeenCalled();
		expect(fetching).toHaveBeenCalledTimes(2);
		await pass(1);
		await show("visible");
		await show("visible");
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it.each(UNUSABLE)(
		"never reloads by itself when the last reload cannot be %s",
		async (_, storage) => {
			replace("sessionStorage", storage);
			await start(challenge);
			await show("visible");
			expect(reload).not.toHaveBeenCalled();
		},
	);

	it("is not reloaded for another problem", async () => {
		await start(offline);
		await show("visible");
		expect(reload).not.toHaveBeenCalled();
	});
});

describe("retryData", () => {
	it("reloads a challenged page every time", async () => {
		await start(challenge);
		loader.retryData();
		loader.retryData();
		expect(reload).toHaveBeenCalledTimes(2);
		expect(fetching).toHaveBeenCalledTimes(1);
	});

	it("asks again after another problem", async () => {
		await start(offline);
		reply = good('"a"');
		loader.retryData();
		await settle();
		expect(reload).not.toHaveBeenCalled();
		expect(dataStatus.value.problem).toBeNull();
	});
});

describe("the snapshot", () => {
	it("is shown after 5 seconds without an answer, and the request goes on", async () => {
		snapshotReply = taken(HOUR);
		await start(untilAborted);
		await pass(5 * SECOND - 1);
		expect(askingSnapshot).not.toHaveBeenCalled();
		expect(dataStatus.value.phase).toBe("loading");
		await pass(1);
		expect(askingSnapshot.mock.calls).toEqual([
			[
				"/sessions-snapshot.json",
				{ cache: "no-cache", headers: {}, signal: expect.any(AbortSignal) },
			],
		]);
		expect(schedule.value).toEqual(wire.reviveSchedule(payload));
		expect(dataStatus.value).toEqual(shownAs("failed"));
		const [, { signal }] = fetching.mock.calls[0] as [string, RequestInit];
		expect(signal?.aborted).toBe(false);
		await pass(ANSWER_LIMIT - 5 * SECOND - 1);
		expect(signal?.aborted).toBe(false);
		await pass(1);
		expect(signal?.aborted).toBe(true);
		expect(dataStatus.value.problem).toBe("failed");
		expect(fetching).toHaveBeenCalledTimes(1);
		expect(askingSnapshot).toHaveBeenCalledTimes(1);
	});

	it.each([
		["fresh", 0],
		["from the future, because the clock is slow", -30 * MINUTE],
	])("counts as old data when it seems %s", async (_, age) => {
		snapshotReply = taken(age);
		await start(untilAborted);
		const dataAt = ago(age);
		await pass(5 * SECOND);
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: new Date(dataAt.getTime() + 5 * SECOND),
			problem: "failed",
		});
	});

	it("is shown and kept instead of one that another tab has stored since", async () => {
		const snapshot = later();
		snapshotReply = snapshot.waiting;
		await start(untilAborted);
		await pass(5 * SECOND);
		keepSnapshot(2 * HOUR);
		await snapshot.answer(taken(MINUTE));
		expect(schedule.value?.skipped).toEqual([]);
		expect(dataStatus.value).toEqual(shownAs("failed", MINUTE));
		expect(keptEtag()).toBe('"s"');
	});

	it("does not keep a challenged page from reloading while it seems fresh", async () => {
		snapshotReply = taken(0);
		await start(challenge);
		await show("visible");
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it("leaves sessions alone that another tab stores while it is drawn", async () => {
		snapshotReply = taken(HOUR);
		const stop = schedule.subscribe((value) => {
			if (value !== null) keepCopy('"a"', MINUTE);
		});
		await start(broken);
		stop();
		expect(dataStatus.value).toEqual(shownAs("failed"));
		expect(keptEtag()).toBe('"a"');
	});

	it("shows recent sessions from another tab without a notice", async () => {
		const snapshot = later();
		snapshotReply = snapshot.waiting;
		await start(untilAborted);
		await pass(5 * SECOND);
		keepCopy('"a"', 10 * MINUTE);
		await snapshot.answer(taken(HOUR));
		expect(dataStatus.value).toEqual(shownAs(null, 10 * MINUTE));
	});

	it.each(PROBLEMS)("is shown at once: %s", async (_, problem, expected) => {
		snapshotReply = taken(HOUR);
		await start(problem);
		expect(schedule.value).toEqual(wire.reviveSchedule(payload));
		// A device that has just loaded the snapshot is not offline.
		expect(dataStatus.value).toEqual(
			shownAs(expected === "offline" ? "failed" : expected),
		);
		await pass(5 * SECOND);
		expect(askingSnapshot).toHaveBeenCalledTimes(1);
	});

	it("keeps the loading screen until it has arrived after a failure", async () => {
		const snapshot = later();
		snapshotReply = snapshot.waiting;
		await start(broken);
		expect(dataStatus.value.phase).toBe("loading");
		await snapshot.answer(taken(HOUR));
		expect(dataStatus.value).toEqual(shownAs("failed"));
	});

	it("is given up after 55 seconds without data", async () => {
		snapshotReply = untilAborted;
		await start(broken);
		await pass(LIMIT);
		expect(dataStatus.value).toEqual({
			phase: "failed",
			dataAt: null,
			problem: "failed",
		});
	});

	it("says that the device is offline when the connection drops later", async () => {
		const sessions = later();
		snapshotReply = taken(HOUR);
		await start(sessions.waiting);
		await pass(5 * SECOND);
		await sessions.fail();
		expect(dataStatus.value.problem).toBe("offline");
	});

	it("is not asked for when there is a stored copy", async () => {
		keepCopy('"a"', HOUR);
		snapshotReply = taken(MINUTE);
		await start(untilAborted);
		await pass(ANSWER_LIMIT);
		expect(dataStatus.value.problem).toBe("failed");
		expect(askingSnapshot).not.toHaveBeenCalled();
	});

	it("is not asked for when the sessions arrive quickly", async () => {
		const sessions = later();
		snapshotReply = taken(HOUR);
		await start(sessions.waiting);
		await pass(5 * SECOND - 1);
		await sessions.answer(good('"a"'));
		await pass(MINUTE);
		expect(askingSnapshot).not.toHaveBeenCalled();
	});

	it("is not asked for while the sessions are on their way", async () => {
		let body: ReadableStreamDefaultController<Uint8Array> | undefined;
		snapshotReply = taken(HOUR);
		await start(
			() =>
				new Response(
					new ReadableStream<Uint8Array>({
						start: (controller) => {
							body = controller;
						},
					}),
				),
		);
		await pass(30 * SECOND);
		expect(askingSnapshot).not.toHaveBeenCalled();
		body?.enqueue(new TextEncoder().encode(JSON.stringify(payload)));
		body?.close();
		await settle();
		expect(dataStatus.value.phase).toBe("ready");
		expect(askingSnapshot).not.toHaveBeenCalled();
	});

	it("is dropped when the sessions arrive first", async () => {
		const sessions = later();
		snapshotReply = untilAborted;
		await start(sessions.waiting);
		await pass(5 * SECOND);
		const [, { signal }] = askingSnapshot.mock.calls[0] as [
			string,
			RequestInit,
		];
		expect(signal?.aborted).toBe(false);
		await sessions.answer(good('"a"'));
		expect(signal?.aborted).toBe(true);
		expect(dataStatus.value).toEqual(shownAs(null, 0));
		expect(keptEtag()).toBe('"a"');
	});

	it("changes nothing when it was read just before the sessions arrived", async () => {
		const sessions = later();
		snapshotReply = taken(HOUR, { payload: partial });
		await start(sessions.waiting);
		const storage = Promise.withResolvers<void>();
		const { open } = caches;
		replace("caches", {
			open: async (name: string) => {
				await storage.promise;
				return open(name);
			},
		});
		await pass(5 * SECOND);
		await sessions.answer(good('"a"'));
		storage.resolve();
		await settle();
		expect(schedule.value?.skipped).toEqual([]);
		expect(dataStatus.value).toEqual(shownAs(null, 0));
		expect(keptEtag()).toBe('"a"');
	});

	it.each([
		["arrives", taken(HOUR), "ready"],
		["is missing", missing, "failed"],
	])("does not wait for storage that hangs: %s", async (_, answer, phase) => {
		snapshotReply = answer;
		const sessions = later();
		await start(sessions.waiting);
		await hangReading();
		await sessions.answer(broken);
		await pass(2 * SECOND);
		expect(dataStatus.value).toMatchObject({ phase, problem: "failed" });
		// The look before the write gives up in the same way.
		await pass(2 * SECOND);
	});

	it("is replaced by the function's answer, even one that seems older", async () => {
		const sessions = later();
		snapshotReply = taken(HOUR);
		await start(sessions.waiting);
		await pass(5 * SECOND);
		await sessions.answer(good('"b"', { data: partial, age: 2 * HOUR }));
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(dataStatus.value.dataAt).toEqual(ago(2 * HOUR));
		expect(keptEtag()).toBe('"b"');
		reply = good('"c"', { age: 3 * HOUR });
		await passChecks();
		expect(schedule.value?.skipped).toEqual(partial.skipped);
	});

	it("is replaced by the next check", async () => {
		snapshotReply = taken(HOUR);
		await start(broken);
		reply = good('"b"', { data: partial });
		await pass(5 * MINUTE);
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(dataStatus.value).toEqual(shownAs(null, 0));
		expect(askingSnapshot).toHaveBeenCalledTimes(1);
	});

	it("is stored like an answer and confirmed by its tag", async () => {
		snapshotReply = taken(HOUR);
		await start(broken);
		expect(keptEtag()).toBe('"s"');
		expect(keptTime()).toBe(ago(HOUR).toISOString());
		expect(await stored.get("/api/sessions")?.json()).toEqual(sample);
		await refresh(() => new Response(null, { status: 304 }));
		const [, options] = fetching.mock.lastCall as [string, RequestInit];
		expect(options.headers).toEqual({ "If-None-Match": '"s"' });
		expect(dataStatus.value).toEqual(shownAs(null, 0));
		expect(confirmedTime()).toBe(START.toISOString());
	});

	it("has its notice at once after a reload, until an answer arrives", async () => {
		snapshotReply = taken(HOUR);
		await start(broken);
		const sessions = later();
		await reopen(sessions.waiting);
		expect(dataStatus.value).toEqual(shownAs("failed"));
		await sessions.answer(good('"b"'));
		expect(dataStatus.value).toEqual(shownAs(null, 0));
	});

	it("is replaced after a reload by an answer that seems older", async () => {
		snapshotReply = taken(2 * MINUTE);
		await start(broken);
		await reopen(good('"b"', { data: partial, age: 4 * MINUTE }));
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(dataStatus.value).toEqual(shownAs(null, 4 * MINUTE));
		expect(keptEtag()).toBe('"b"');
	});

	it("counts as an answer after a reload once it has been confirmed", async () => {
		snapshotReply = taken(2 * MINUTE);
		await start(broken);
		await refresh(() => new Response(null, { status: 304 }));
		await reopen(good('"b"', { data: partial, age: 4 * MINUTE }));
		expect(schedule.value?.skipped).toEqual([]);
	});

	it("gives way to sessions that another tab has stored since", async () => {
		const snapshot = later();
		snapshotReply = snapshot.waiting;
		await start(broken);
		stored.set(
			"/api/sessions",
			answered(good('"a"', { data: partial, age: MINUTE })),
		);
		await snapshot.answer(taken(HOUR));
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(dataStatus.value).toEqual(shownAs("failed", MINUTE));
		expect(keptEtag()).toBe('"a"');
		await refresh(good('"b"', { age: 2 * MINUTE }));
		expect(schedule.value?.skipped).toEqual(partial.skipped);
	});

	it.each([
		["is missing", missing],
		["is refused", broken],
		["cannot be reached", offline],
	])("leaves the failure as it is when it %s", async (_, answer) => {
		snapshotReply = answer;
		await start(broken);
		expect(dataStatus.value).toEqual({
			phase: "failed",
			dataAt: null,
			problem: "failed",
		});
		expect(stored.size).toBe(0);
		await start(offline);
		expect(dataStatus.value.problem).toBe("offline");
	});

	it("is asked for again by the next try without data", async () => {
		await start(broken);
		snapshotReply = taken(HOUR);
		loader.retryData();
		await settle();
		expect(askingSnapshot).toHaveBeenCalledTimes(2);
		expect(dataStatus.value).toEqual(shownAs("failed"));
	});
});

describe("a look at storage that is slow when the snapshot arrives", () => {
	// Two looks: one before the snapshot is shown (0 to 3 seconds) and one before it is written (2 to 5).
	const showSlowly = async () => {
		const snapshot = later();
		snapshotReply = snapshot.waiting;
		await start(broken);
		const { caches: fast } = globalThis;
		await slowReading(3);
		await snapshot.answer(taken(HOUR));
		await pass(2 * SECOND);
		expect(dataStatus.value.phase).toBe("ready");
		return () => replace("caches", fast);
	};

	it("stores the snapshot when it finds nothing", async () => {
		const speedUp = await showSlowly();
		await pass(3 * SECOND - 1);
		expect(keptEtag()).toBeUndefined();
		await pass(1);
		expect(keptEtag()).toBe('"s"');
		speedUp();
		await reopen(offline);
		expect(dataStatus.value).toEqual(shownAs("offline", HOUR + 5 * SECOND));
	});

	it("stores the snapshot that an answer has confirmed meanwhile", async () => {
		const speedUp = await showSlowly();
		await refresh(unchanged());
		await pass(3 * SECOND);
		speedUp();
		await reopen(offline);
		expect(schedule.value).not.toBeNull();
		expect(dataStatus.value).toEqual(shownAs("offline", 3 * SECOND));
	});

	it("stores the snapshot over an earlier one", async () => {
		await showSlowly();
		keepSnapshot(2 * HOUR);
		await pass(3 * SECOND);
		expect(keptEtag()).toBe('"s"');
	});

	it("keeps the answer that has replaced the snapshot", async () => {
		await showSlowly();
		await refresh(good('"b"', { data: partial }));
		expect(keptEtag()).toBe('"b"');
		await pass(3 * SECOND);
		expect(keptEtag()).toBe('"b"');
		expect(schedule.value?.skipped).toEqual(partial.skipped);
	});

	it("shows an answer that another tab has stored", async () => {
		const snapshot = later();
		snapshotReply = snapshot.waiting;
		await start(broken);
		await slowReading(3);
		const stop = schedule.subscribe((value) => {
			if (value !== null) keepCopy('"a"', MINUTE);
		});
		await snapshot.answer(taken(HOUR));
		await pass(2 * SECOND);
		stop();
		expect(dataStatus.value.dataAt).toEqual(ago(HOUR + 2 * SECOND));
		await pass(3 * SECOND);
		expect(dataStatus.value).toEqual(shownAs("failed", MINUTE + 3 * SECOND));
		expect(keptEtag()).toBe('"a"');
	});
});

describe("a stored copy that is read late", () => {
	const keepPartial = (age: number) => {
		stored.set("/api/sessions", answered(good('"a"', { data: partial, age })));
	};
	const showsCopy = () => schedule.value?.skipped.length === 1;
	const startSlowly = async (seconds: number, first: Reply) => {
		await slowReading(seconds);
		await start(first);
		await pass(2 * SECOND);
	};
	// The look before a snapshot is written would otherwise hold up the next test.
	afterEach(() => pass(2 * SECOND));
	const until = async (seconds: number) => {
		await pass(START.getTime() + seconds * SECOND - Date.now());
	};

	it("is shown during loading, and no snapshot is asked for", async () => {
		keepPartial(20 * MINUTE);
		snapshotReply = taken(HOUR);
		await startSlowly(3, untilAborted);
		expect(fetching).toHaveBeenCalledTimes(1);
		expect(dataStatus.value.phase).toBe("loading");
		await until(3);
		expect(showsCopy()).toBe(true);
		expect(dataStatus.value).toEqual(shownAs(null, 20 * MINUTE + 3 * SECOND));
		await until(100);
		expect(askingSnapshot).not.toHaveBeenCalled();
		await until(112);
		expect(dataStatus.value.problem).toBe("failed");
		expect(showsCopy()).toBe(true);
		expect(askingSnapshot).not.toHaveBeenCalled();
		expect(fetching).toHaveBeenCalledTimes(1);
	});

	it("stops a snapshot that is on its way", async () => {
		keepPartial(20 * MINUTE);
		snapshotReply = untilAborted;
		await startSlowly(10, untilAborted);
		await until(7);
		const [, { signal }] = askingSnapshot.mock.lastCall as [
			string,
			RequestInit,
		];
		expect(signal?.aborted).toBe(false);
		await until(10);
		expect(signal?.aborted).toBe(true);
		expect(showsCopy()).toBe(true);
		expect(dataStatus.value.problem).toBeNull();
	});

	it("is shown with the failure while the snapshot is on its way", async () => {
		keepPartial(MINUTE);
		snapshotReply = untilAborted;
		await startSlowly(3, offline);
		expect(dataStatus.value.phase).toBe("loading");
		await until(3);
		expect(showsCopy()).toBe(true);
		expect(dataStatus.value).toEqual(shownAs("offline", MINUTE + 3 * SECOND));
	});

	it("replaces the failure screen, and the next tries work from it", async () => {
		keepPartial(20 * MINUTE);
		await startSlowly(3, offline);
		expect(dataStatus.value).toEqual({
			phase: "failed",
			dataAt: null,
			problem: "offline",
		});
		await until(3);
		expect(showsCopy()).toBe(true);
		expect(dataStatus.value).toEqual(
			shownAs("offline", 20 * MINUTE + 3 * SECOND),
		);
		loader.retryData();
		await settle();
		expect(sentTag()).toBe('"a"');
		expect(dataStatus.value.problem).toBe("offline");
		expect(showsCopy()).toBe(true);
		reply = unchanged({ age: "0" });
		await pass(5 * MINUTE);
		expect(sentTag()).toBe('"a"');
		expect(dataStatus.value).toEqual(shownAs(null, 0));
		expect(showsCopy()).toBe(true);
	});

	it.each([
		["recent", MINUTE, null],
		["old", 20 * MINUTE, "failed" as const],
	])(
		"replaces a snapshot while the request runs: %s",
		async (_, age, problem) => {
			keepPartial(age);
			snapshotReply = taken(HOUR);
			await startSlowly(10, untilAborted);
			await until(7);
			await until(9);
			expect(showsCopy()).toBe(false);
			expect(dataStatus.value.problem).toBe("failed");
			await until(10);
			expect(showsCopy()).toBe(true);
			expect(dataStatus.value).toEqual(shownAs(problem, age + 10 * SECOND));
			await until(20);
			expect(dataStatus.value).toEqual(shownAs(problem, age + 20 * SECOND));
			expect(fetching).toHaveBeenCalledTimes(1);
		},
	);

	it.each([
		["the server failed", broken, "failed"],
		// The snapshot has proved that there is a connection.
		["the connection dropped", offline, "failed"],
		["the firewall answered", challenge, "challenged"],
	] as const)(
		"replaces a snapshot and keeps the failure: %s",
		async (_, answer, problem) => {
			keepPartial(MINUTE);
			snapshotReply = taken(HOUR);
			await startSlowly(6, answer);
			await until(4);
			expect(showsCopy()).toBe(false);
			await until(6);
			expect(showsCopy()).toBe(true);
			expect(dataStatus.value).toEqual(shownAs(problem, MINUTE + 6 * SECOND));
		},
	);

	it("replaces a snapshot that seems newer", async () => {
		keepPartial(20 * MINUTE);
		snapshotReply = taken(0);
		await startSlowly(10, untilAborted);
		await until(7);
		await until(9);
		expect(showsCopy()).toBe(false);
		await until(10);
		expect(showsCopy()).toBe(true);
	});

	it("is shown during loading when it is a snapshot too", async () => {
		keepSnapshot(MINUTE);
		await startSlowly(3, untilAborted);
		await until(3);
		expect(showsCopy()).toBe(true);
		expect(dataStatus.value.problem).toBe("failed");
	});

	it("replaces a snapshot when another tab has stored it since", async () => {
		snapshotReply = taken(HOUR);
		await start(untilAborted);
		keepPartial(MINUTE);
		await slowReading(3);
		await pass(5 * SECOND);
		await pass(2 * SECOND);
		expect(showsCopy()).toBe(false);
		await pass(SECOND);
		expect(showsCopy()).toBe(true);
		expect(dataStatus.value.problem).toBeNull();
	});

	it("is not lost to a snapshot while every read is slow", async () => {
		keepPartial(5 * MINUTE);
		snapshotReply = taken(6 * HOUR);
		const { caches: fast } = globalThis;
		await startSlowly(10, untilAborted);
		await until(7);
		await until(9);
		expect(showsCopy()).toBe(false);
		await until(12);
		expect(keptEtag()).toBe('"a"');
		replace("caches", fast);
		await reopen(offline);
		expect(showsCopy()).toBe(true);
	});

	it("does not replace a snapshot with an earlier one", async () => {
		keepSnapshot(MINUTE);
		snapshotReply = taken(HOUR);
		await startSlowly(10, untilAborted);
		await until(7);
		await until(9);
		const status = dataStatus.value;
		await until(10);
		expect(showsCopy()).toBe(false);
		expect(dataStatus.value).toBe(status);
	});

	it("replaces an older answer and is stored again", async () => {
		keepPartial(2 * MINUTE);
		const time = keptTime();
		const { caches: fast } = globalThis;
		await startSlowly(3, good('"b"', { age: 9 * MINUTE }));
		expect(showsCopy()).toBe(false);
		expect(keptEtag()).toBe('"b"');
		replace("caches", fast);
		await until(3);
		expect(showsCopy()).toBe(true);
		expect(dataStatus.value).toEqual(shownAs(null, 2 * MINUTE + 3 * SECOND));
		expect(keptEtag()).toBe('"a"');
		expect(keptTime()).toBe(time);
		expect(await stored.get("/api/sessions")?.json()).toEqual(partial);
		await refresh(unchanged());
		expect(sentTag()).toBe('"a"');
	});

	it("is stored again although every look at storage is slow", async () => {
		keepPartial(2 * MINUTE);
		const { caches: fast } = globalThis;
		await startSlowly(3, good('"b"', { age: 20 * HOUR }));
		await until(3);
		expect(showsCopy()).toBe(true);
		expect(keptEtag()).toBe('"b"');
		reply = unchanged({ age: "0" });
		await until(5);
		await until(6);
		expect(keptEtag()).toBe('"a"');
		await pass(25 * MINUTE);
		replace("caches", fast);
		await reopen(offline);
		expect(showsCopy()).toBe(true);
	});

	it("does not replace the newer answer that another tab has stored since", async () => {
		keepPartial(2 * MINUTE);
		const { caches: fast } = globalThis;
		await startSlowly(10, good('"b"', { age: 9 * MINUTE }));
		await until(5);
		keepCopy('"c"', 0);
		replace("caches", fast);
		await until(10);
		expect(showsCopy()).toBe(true);
		expect(dataStatus.value).toEqual(shownAs(null, 2 * MINUTE + 10 * SECOND));
		expect(keptEtag()).toBe('"c"');
	});

	it("is not stored again over the answer that replaces it", async () => {
		keepPartial(2 * MINUTE);
		const { caches: fast } = globalThis;
		await startSlowly(3, good('"b"', { age: 9 * MINUTE }));
		replace("caches", fast);
		await slowReading(1);
		await until(3);
		expect(showsCopy()).toBe(true);
		await refresh(good('"c"'));
		expect(keptEtag()).toBe('"c"');
		await pass(SECOND);
		expect(keptEtag()).toBe('"c"');
	});

	it.each([
		["goes when the copy is recent", MINUTE, null],
		["stays when the copy is old too", 20 * MINUTE, "failed" as const],
	])("the notice of an old answer %s", async (_, age, problem) => {
		keepPartial(age);
		await startSlowly(80, good('"b"', { age: 2 * HOUR }));
		await passChecks();
		expect(dataStatus.value.problem).toBe("failed");
		await until(80);
		expect(showsCopy()).toBe(true);
		expect(dataStatus.value.problem).toBe(problem);
	});

	it("does not bring back a failure that an answer has ended", async () => {
		keepPartial(MINUTE);
		await startSlowly(6, offline);
		await refreshLater(good('"b"', { age: 2 * HOUR }));
		await until(6);
		expect(showsCopy()).toBe(true);
		expect(dataStatus.value.problem).toBeNull();
	});

	it.each([
		["newer", 2 * MINUTE, MINUTE],
		["exactly as old", 2 * MINUTE + 2 * SECOND, 2 * MINUTE + 2 * SECOND],
		["older, but the copy is from the future", -HOUR, MINUTE],
	])("is dropped when the answer is %s", async (_, age, answerAge) => {
		stored.set(
			"/api/sessions",
			answered(good('"a"', { data: partial, age: age - 2 * SECOND })),
		);
		await startSlowly(3, good('"b"', { age: answerAge }));
		const status = dataStatus.value;
		await until(3);
		expect(showsCopy()).toBe(false);
		expect(dataStatus.value).toBe(status);
		expect(keptEtag()).toBe('"b"');
		await refresh(unchanged());
		expect(sentTag()).toBe('"b"');
	});

	it("is dropped when it is a snapshot and an answer is shown", async () => {
		keepSnapshot(MINUTE);
		await startSlowly(3, good('"b"', { age: 9 * MINUTE }));
		await until(3);
		expect(showsCopy()).toBe(false);
		expect(keptEtag()).toBe('"b"');
	});

	it("is not confirmed by an answer about the sessions it replaced", async () => {
		keepPartial(2 * MINUTE);
		await startSlowly(6, good('"b"', { age: 9 * MINUTE }));
		const sessions = later();
		await refreshLater(sessions.waiting);
		expect(sentTag()).toBe('"b"');
		await until(6);
		expect(showsCopy()).toBe(true);
		reply = good('"c"');
		await sessions.answer(unchanged({ age: "0" }));
		expect(fetching).toHaveBeenCalledTimes(3);
		expect(sentTag()).toBe('"a"');
		expect(showsCopy()).toBe(false);
		expect(dataStatus.value).toEqual(shownAs(null, 0));
		expect(keptEtag()).toBe('"c"');
	});

	it.each([
		["during loading", 3, untilAborted, missing],
		["after the failure", 3, offline, missing],
		["over a snapshot", 10, untilAborted, taken(HOUR)],
		["after an older answer", 3, good('"b"', { age: 9 * MINUTE }), missing],
		["after a newer answer", 3, good('"b"'), missing],
	] as [string, number, Reply, Reply][])(
		"never makes two requests run at once: %s",
		async (_, seconds, first, snapshot) => {
			keepPartial(MINUTE);
			snapshotReply = snapshot;
			let active = 0;
			let most = 0;
			const counted =
				(from: Reply): Reply =>
				async (signal) => {
					active += 1;
					most = Math.max(most, active);
					await Bun.sleep(100);
					try {
						return await from(signal);
					} finally {
						active -= 1;
					}
				};
			// The address code asks for a refresh as soon as sessions are shown.
			const stop = schedule.subscribe((value) => {
				if (value !== null) loader.refreshData();
			});
			await startSlowly(seconds, counted(first));
			for (let passed = 2; passed < 12; passed += 0.5) {
				await pass(SECOND / 2);
				loader.retryData();
				device.dispatchEvent(new Event("online"));
			}
			reply = counted(good('"c"'));
			await pass(5 * MINUTE);
			await pass(5 * MINUTE);
			stop();
			expect(most).toBe(1);
			expect(dataStatus.value.problem).toBeNull();
		},
	);
});

describe("a request that hangs", () => {
	const comeOnline = async () => {
		device.dispatchEvent(new Event("online"));
		await settle();
	};
	const signalOf = (call: number) =>
		(fetching.mock.calls[call] as [string, RequestInit])[1]
			.signal as AbortSignal;
	const LOADING = { phase: "loading" as const, dataAt: null, problem: null };

	it("is replaced when the connection comes back", async () => {
		await start(untilAborted);
		await pass(20 * SECOND);
		reply = good('"a"');
		const seen: unknown[] = [];
		const stop = dataStatus.subscribe((value) => seen.push(value));
		await comeOnline();
		stop();
		expect(signalOf(0).aborted).toBe(true);
		expect(fetching).toHaveBeenCalledTimes(2);
		expect(seen).toEqual([LOADING, shownAs(null, 0), shownAs(null, 0)]);
		await pass(5 * MINUTE - 20 * SECOND - 1);
		expect(fetching).toHaveBeenCalledTimes(2);
		await pass(1);
		expect(fetching).toHaveBeenCalledTimes(3);
	});

	it("is not replaced once its answer has begun", async () => {
		let body: ReadableStreamDefaultController<Uint8Array> | undefined;
		await start(
			() =>
				new Response(
					new ReadableStream<Uint8Array>({
						start: (controller) => {
							body = controller;
						},
					}),
				),
		);
		await pass(20 * SECOND);
		await comeOnline();
		await show("visible");
		expect(signalOf(0).aborted).toBe(false);
		body?.enqueue(new TextEncoder().encode(JSON.stringify(payload)));
		body?.close();
		await settle();
		expect(fetching).toHaveBeenCalledTimes(1);
		expect(dataStatus.value.phase).toBe("ready");
	});

	it.each([
		["goes on after 5 seconds", 5 * SECOND, 1],
		["goes on after exactly 10 seconds", 10 * SECOND, 1],
		["is replaced after more than 10 seconds", 10 * SECOND + 1, 2],
		["is replaced after 15 seconds", 15 * SECOND, 2],
	])("on return to the tab %s", async (_, waited, requests) => {
		await start(untilAborted);
		await pass(waited);
		await show("hidden");
		expect(fetching).toHaveBeenCalledTimes(1);
		await show("visible");
		expect(fetching).toHaveBeenCalledTimes(requests);
		expect(signalOf(0).aborted).toBe(requests === 2);
		expect(dataStatus.value).toEqual(LOADING);
	});

	it("counts the 10 seconds from the latest request", async () => {
		await start(untilAborted);
		await pass(15 * SECOND);
		await show("visible");
		await pass(10 * SECOND);
		await show("visible");
		expect(fetching).toHaveBeenCalledTimes(2);
		await pass(1);
		await show("visible");
		expect(fetching).toHaveBeenCalledTimes(3);
	});

	it("goes on when the visitor tries again", async () => {
		await start(untilAborted);
		await pass(20 * SECOND);
		loader.retryData();
		await settle();
		expect(fetching).toHaveBeenCalledTimes(1);
		expect(signalOf(0).aborted).toBe(false);
	});

	it("is replaced once when the connection comes back three times at once", async () => {
		await start(untilAborted);
		for (let i = 0; i < 3; i++) device.dispatchEvent(new Event("online"));
		await settle();
		expect(fetching).toHaveBeenCalledTimes(2);
		expect(signalOf(1).aborted).toBe(false);
	});

	it("is replaced each time, and the last request keeps its full time", async () => {
		await start(untilAborted);
		for (let request = 0; request < 3; request++) {
			await pass(SECOND);
			await comeOnline();
			expect(signalOf(request).aborted).toBe(true);
			expect(fetching).toHaveBeenCalledTimes(request + 2);
		}
		await pass(ANSWER_LIMIT - 1);
		expect(dataStatus.value).toEqual(LOADING);
		await pass(1);
		expect(dataStatus.value).toEqual({
			phase: "failed",
			dataAt: null,
			problem: "failed",
		});
		reply = good('"a"');
		await pass(5 * MINUTE - ANSWER_LIMIT - 3 * SECOND);
		expect(dataStatus.value).toEqual(shownAs(null, 0));
		expect(fetching).toHaveBeenCalledTimes(5);
	});

	it("leaves a snapshot and its notice on screen", async () => {
		snapshotReply = taken(HOUR);
		await start(untilAborted);
		await pass(5 * SECOND);
		const { value } = schedule;
		const status = dataStatus.value;
		await pass(15 * SECOND);
		await comeOnline();
		expect(sentTag()).toBe('"s"');
		await pass(20 * SECOND);
		expect(schedule.value).toBe(value);
		expect(dataStatus.value).toBe(status);
		expect(askingSnapshot).toHaveBeenCalledTimes(1);
	});

	it("leaves sessions on screen without a notice, and keeps their tag", async () => {
		await start(good('"a"'));
		await refreshLater(untilAborted);
		await pass(20 * SECOND);
		const status = dataStatus.value;
		await comeOnline();
		expect(sentTag()).toBe('"a"');
		expect(dataStatus.value).toBe(status);
		expect(askingSnapshot).not.toHaveBeenCalled();
	});

	it("does not start the wait for the snapshot again", async () => {
		snapshotReply = taken(HOUR);
		await start(untilAborted);
		await pass(4 * SECOND);
		await comeOnline();
		await pass(SECOND - 1);
		expect(askingSnapshot).not.toHaveBeenCalled();
		await pass(1);
		expect(askingSnapshot).toHaveBeenCalledTimes(1);
		expect(dataStatus.value).toEqual(shownAs("failed"));
	});

	it("gets a snapshot although the connection comes back every 4 seconds", async () => {
		snapshotReply = taken(HOUR);
		await start(untilAborted);
		for (let i = 0; i < 2; i++) {
			await pass(4 * SECOND);
			await comeOnline();
		}
		expect(dataStatus.value).toEqual(shownAs("failed", HOUR + 3 * SECOND));
		expect(askingSnapshot).toHaveBeenCalledTimes(1);
	});

	it("is followed at once by another try for a snapshot that has failed", async () => {
		snapshotReply = offline;
		await start(untilAborted);
		await pass(20 * SECOND);
		expect(askingSnapshot).toHaveBeenCalledTimes(1);
		snapshotReply = taken(HOUR);
		await comeOnline();
		expect(askingSnapshot).toHaveBeenCalledTimes(2);
		expect(dataStatus.value).toEqual(shownAs("failed"));
	});

	it("does not make a missing snapshot be asked for more than once per restart", async () => {
		await start(untilAborted);
		await pass(20 * SECOND);
		await comeOnline();
		await pass(ANSWER_LIMIT);
		expect(dataStatus.value.phase).toBe("failed");
		expect(askingSnapshot).toHaveBeenCalledTimes(2);
	});

	const after =
		(seconds: number, next: Reply): Reply =>
		(signal) =>
			new Promise((resolve, reject) => {
				signal.addEventListener("abort", () => reject(signal.reason));
				setTimeout(() => resolve(answered(next)), seconds * SECOND);
			});
	const snapshotSignal = (call: number) =>
		(askingSnapshot.mock.calls[call] as [string, RequestInit])[1]
			.signal as AbortSignal;

	it("is given up together with a snapshot that hangs, after its time limit too", async () => {
		snapshotReply = untilAborted;
		await start(untilAborted);
		await pass(5 * SECOND);
		await pass(65 * SECOND);
		expect(snapshotSignal(0).aborted).toBe(true);
		snapshotReply = taken(HOUR);
		await comeOnline();
		expect(askingSnapshot).toHaveBeenCalledTimes(2);
		expect(dataStatus.value).toEqual(shownAs("failed"));
	});

	it("does not pass the time limit of a failed snapshot on to the next one", async () => {
		snapshotReply = offline;
		await start(untilAborted);
		await pass(5 * SECOND);
		await pass(35 * SECOND);
		snapshotReply = after(21, taken(HOUR));
		await comeOnline();
		await pass(20 * SECOND);
		expect(snapshotSignal(1).aborted).toBe(false);
		expect(dataStatus.value).toEqual(LOADING);
		await pass(SECOND);
		expect(dataStatus.value).toEqual(shownAs("failed"));
	});

	it.each([
		["the connection comes back", comeOnline],
		["the visitor returns", () => show("visible")],
	])(
		"is given up together with a snapshot that hangs when %s",
		async (_, comeBack) => {
			snapshotReply = untilAborted;
			await start(untilAborted);
			await pass(5 * SECOND);
			await pass(15 * SECOND);
			expect(snapshotSignal(0).aborted).toBe(false);
			snapshotReply = taken(HOUR);
			const seen: unknown[] = [];
			const stop = dataStatus.subscribe((value) => seen.push(value));
			await comeBack();
			stop();
			expect(snapshotSignal(0).aborted).toBe(true);
			expect(askingSnapshot).toHaveBeenCalledTimes(2);
			expect(seen).toEqual([LOADING, shownAs("failed")]);
		},
	);

	it("does not stop a snapshot whose answer has begun", async () => {
		let body: ReadableStreamDefaultController<Uint8Array> | undefined;
		snapshotReply = () =>
			new Response(
				new ReadableStream<Uint8Array>({
					start: (controller) => {
						body = controller;
					},
				}),
			);
		await start(untilAborted);
		await pass(5 * SECOND);
		await pass(15 * SECOND);
		await comeOnline();
		expect(askingSnapshot).toHaveBeenCalledTimes(1);
		expect(snapshotSignal(0).aborted).toBe(false);
		const text = await answered(taken(HOUR)).text();
		body?.enqueue(new TextEncoder().encode(text));
		body?.close();
		await settle();
		expect(dataStatus.value).toEqual(shownAs("failed"));
	});

	it("starts no checks of its own", async () => {
		await start(good('"a"', { age: 20 * MINUTE }));
		reply = untilAborted;
		await pass(5 * SECOND);
		reply = good('"b"', { age: 20 * MINUTE });
		await comeOnline();
		expect(fetching).toHaveBeenCalledTimes(3);
		await passChecks();
		expect(fetching).toHaveBeenCalledTimes(6);
		await pass(MINUTE);
		expect(fetching).toHaveBeenCalledTimes(6);
	});
});

const randomFrom = (seed: number) => {
	let state = seed;
	return (below: number) => {
		state = (state * 48_271) % 2_147_483_647;
		return state % below;
	};
};

describe("a long random run", () => {
	// In the last run a late copy has to be stored again while every look is slow.
	it.each([...Array.from({ length: 40 }, (_, seed) => seed + 1), 1034])(
		"keeps its promises: seed %i",
		async (seed) => {
			const random = randomFrom(seed);
			const pick = <T>(...choices: T[]) => choices[random(choices.length)] as T;

			let quick = false;
			const wait = () => {
				if (quick) return;
				const ms = pick(0, 0, 500, 1_500, 3_000, 12_000);
				return ms === 0 ? undefined : Bun.sleep(ms);
			};
			const cache = await caches.open("");
			if (seed % 2 === 0) keepCopy('"early"', random(30) * MINUTE);
			let lostAnswers = 0;
			replace("caches", {
				open: async () => ({
					put: async (key: string, response: Response) => {
						if (key === "/api/sessions") await wait();
						const isSnapshot = (of: Response | undefined) =>
							of?.headers.get("x-snapshot") === "1";
						if (key === "/api/sessions" && isSnapshot(response)) {
							const before = stored.get(key);
							if (before && !isSnapshot(before)) lostAnswers += 1;
						}
						await cache.put(key, response);
					},
					match: async (key: string) => {
						const found = await cache.match(key);
						await wait();
						return found;
					},
					delete: cache.delete,
				}),
			});

			let active = 0;
			let most = 0;
			let version = 0;
			const answer: Reply = async (signal) => {
				active += 1;
				most = Math.max(most, active);
				try {
					const chosen = pick<Reply>(
						good(`"${version++}"`),
						good(`"${version++}"`, { age: random(30) * MINUTE }),
						sentTag() === null ? broken : unchanged({ age: "0" }),
						broken,
						offline,
						untilAborted,
						untilAborted,
					);
					if (chosen !== untilAborted) {
						const { promise, reject } = Promise.withResolvers<never>();
						signal.addEventListener("abort", () => reject(signal.reason));
						await Promise.race([Bun.sleep(random(20) * SECOND), promise]);
					}
					return await chosen(signal);
				} finally {
					active -= 1;
				}
			};
			const snapshotAt = ago(pick(HOUR, -HOUR));
			const generatedAt = snapshotAt.toISOString();
			snapshotReply = pick(taken(0, { generatedAt }), missing);

			let shownAt = Number.NEGATIVE_INFINITY;
			await start(answer);
			// A short run ends before a later answer can hide what went wrong.
			const steps = pick(5, 300);
			for (let step = 0; step < steps; step++) {
				await pass(pick(100, 1_000, 4_000, 11_000, 30_000));
				const event = random(8);
				if (event === 0) device.dispatchEvent(new Event("online"));
				if (event === 1) await show("visible");
				if (event === 2) await show("hidden");
				if (event === 3) loader.retryData();
				await settle();

				if (shownAt === Number.NEGATIVE_INFINITY && schedule.value === null) {
					continue;
				}
				expect(schedule.value).not.toBeNull();
				const time = Number(dataStatus.value.dataAt);
				// The snapshot's time comes from another clock, so an answer may seem older.
				if (shownAt !== snapshotAt.getTime()) {
					expect(time).toBeGreaterThanOrEqual(shownAt);
				}
				shownAt = time;
			}
			expect(most).toBe(1);
			expect(lostAnswers).toBe(0);

			reply = broken;
			await show("visible");
			for (let i = 0; i < 20; i++) await pass(MINUTE);
			const keptAt = Math.max(
				Date.parse(String(keptTime())),
				stored.get("/api/sessions/confirmed-at")?.headers.get("etag") ===
					keptEtag()
					? Date.parse(String(confirmedTime()))
					: 0,
			);
			if (schedule.value !== null) {
				expect(keptAt).toBeGreaterThanOrEqual(Number(dataStatus.value.dataAt));
			}

			quick = true;
			reply = good('"last"');
			for (let i = 0; i < 20; i++) await pass(MINUTE);
			expect(keptEtag()).toBe('"last"');
		},
	);
});

describe("a random first visit without an answer", () => {
	it.each(Array.from({ length: 40 }, (_, seed) => seed + 1))(
		"shows the snapshot soon after the last restart: seed %i",
		async (seed) => {
			const random = randomFrom(seed);
			const pick = <T>(...choices: T[]) => choices[random(choices.length)] as T;
			await slowReading(pick(0, 1, 3, 12));
			snapshotReply = (signal) => pick(offline, untilAborted, missing)(signal);
			await start(untilAborted);
			const steps = 5 + random(60);
			for (let second = 0; second < steps; second++) {
				await pass(SECOND);
				if (random(6) === 0) device.dispatchEvent(new Event("online"));
				if (random(6) === 0) await show("visible");
				await settle();
			}
			expect(schedule.value).toBeNull();
			snapshotReply = taken(HOUR);
			device.dispatchEvent(new Event("online"));
			await settle();
			for (let second = 0; second < 15; second++) await pass(SECOND);
			expect(schedule.value).not.toBeNull();
			for (let i = 0; i < 40; i++) await pass(SECOND);
		},
	);
});
