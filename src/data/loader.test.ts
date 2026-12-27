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
import type { DataProblem, Payload } from "../core/types";
import * as wire from "../core/wire";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import { dataStatus, schedule } from "../state/store";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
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

const holding =
	(...sessions: unknown[]): Reply =>
	() =>
		new Response(JSON.stringify({ ...payload, sessions }), {
			headers: { etag: '"x"', "x-generated-at": START.toISOString() },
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
let reply: Reply;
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

const settle = async () => {
	for (let i = 0; i < 100; i++) await Promise.resolve();
};
const pass = async (ms: number) => {
	jest.advanceTimersByTime(ms);
	await settle();
};
const start = async (first: Reply) => {
	reply = first;
	loader.startData();
	await settle();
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
const keptTime = () =>
	stored.get("/api/sessions")?.headers.get("x-generated-at");
const confirmedTime = () =>
	stored.get("/api/sessions/confirmed-at")?.headers.get("x-generated-at");
const keptEtag = () => stored.get("/api/sessions")?.headers.get("etag");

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
	fetching = spyOn(globalThis, "fetch").mockImplementation((async (
		_: string,
		{ signal }: { signal: AbortSignal },
	) => reply(signal)) as never) as never;

	// The loader remembers what it applied, so every test gets a new one.
	loader = await import(`./loader?copy=${copies++}`);
});

afterEach(() => {
	fetching.mockRestore();
	jest.useRealTimers();
	for (const undo of restore) undo();
});

describe("startData", () => {
	it("loads the sessions on the first visit and keeps a copy", async () => {
		await start(good('"a"'));
		expect(fetching.mock.calls).toEqual([
			["/api/sessions", { cache: "no-cache", signal: expect.any(AbortSignal) }],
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
		await pass(5 * SECOND);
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

	it("clears the problem when the second one is older too", async () => {
		await start(good('"a"'));
		const status = dataStatus.value;
		await refresh(offline);
		await refreshLater(older(20 * MINUTE));
		await pass(5 * SECOND);
		expect(fetching).toHaveBeenCalledTimes(4);
		expect(dataStatus.value).toEqual(status);
	});
});

describe("a stalled connection", () => {
	const STALLS: [string, Reply][] = [
		["before the answer", untilAborted],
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
		],
	];

	it.each(STALLS)("%s is a failure after 30 seconds", async (_, stalled) => {
		await start(stalled);
		await pass(30 * SECOND - 1);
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
	});

	it("keeps good data", async () => {
		await start(good('"a"'));
		const before = schedule.value;
		await refreshLater(untilAborted);
		await pass(30 * SECOND);
		expect(schedule.value).toBe(before);
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: START,
			problem: "failed",
		});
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

	it("may take longer than 30 seconds while data keeps arriving", async () => {
		await start(slow);
		await pass(20 * SECOND);
		for (const piece of [0, 1, 2]) {
			await pass(30 * SECOND - 1);
			body.enqueue(bytes.slice(piece * third, (piece + 1) * third));
			await settle();
		}
		await pass(30 * SECOND - 1);
		expect(dataStatus.value.phase).toBe("loading");
		body.close();
		await settle();
		expect(schedule.value).toEqual(wire.reviveSchedule(payload));
		expect(dataStatus.value.problem).toBeNull();
	});

	it("is a failure when it pauses for 30 seconds", async () => {
		await start(slow);
		await pass(20 * SECOND);
		body.enqueue(bytes.slice(0, third));
		await settle();
		await pass(30 * SECOND - 1);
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

	it("is shown and checked once more after 5 seconds", async () => {
		await start(old);
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: ago(10 * MINUTE + 1),
			problem: null,
		});
		await pass(5 * SECOND - 1);
		expect(fetching).toHaveBeenCalledTimes(1);
		reply = good('"b"', { data: partial });
		await pass(1);
		expect(fetching).toHaveBeenCalledTimes(2);
		expect(schedule.value?.skipped).toEqual(partial.skipped);
		expect(dataStatus.value.problem).toBeNull();
	});

	it("is a failure when the second answer is old too", async () => {
		await start(old);
		await pass(5 * SECOND);
		expect(dataStatus.value.phase).toBe("ready");
		expect(dataStatus.value.problem).toBe("failed");
		await pass(5 * SECOND);
		expect(fetching).toHaveBeenCalledTimes(2);
	});

	it("reports what went wrong with the second check", async () => {
		await start(old);
		reply = offline;
		await pass(5 * SECOND);
		expect(dataStatus.value.problem).toBe("offline");
		expect(schedule.value).not.toBeNull();
	});
});

describe("a device clock that is wrong", () => {
	const HOUR = 60 * MINUTE;
	const server =
		(ahead: number, age: number, from: Reply = good('"a"')): Reply =>
		(signal) => {
			const { body, status, headers } = from(signal) as Response;
			const answer = new Response(body, { status, headers });
			const at = Math.floor((Date.now() - ahead) / SECOND) * SECOND;
			answer.headers.set("date", new Date(at).toUTCString());
			answer.headers.set("x-generated-at", new Date(at - age).toISOString());
			return answer;
		};

	it.each([
		["fast", HOUR],
		["slow", -HOUR],
	])("does not make fresh data old: %s", async (_, ahead) => {
		await start(server(ahead, 10 * MINUTE));
		await pass(5 * SECOND);
		expect(fetching).toHaveBeenCalledTimes(1);
		expect(dataStatus.value).toEqual({
			phase: "ready",
			dataAt: ago(ahead + 10 * MINUTE + 5 * SECOND),
			problem: null,
		});
	});

	it.each([
		["fast", HOUR],
		["slow", -HOUR],
	])("does not make old data fresh: %s", async (_, ahead) => {
		await start(server(ahead, 10 * MINUTE + 1));
		await pass(5 * SECOND);
		expect(fetching).toHaveBeenCalledTimes(2);
		expect(dataStatus.value.problem).toBe("failed");
	});

	it("is not used to date an answer that has no time of its own", async () => {
		await start((signal) => {
			const answer = server(HOUR, 0)(signal) as Response;
			answer.headers.delete("x-generated-at");
			return answer;
		});
		expect(dataStatus.value.dataAt).toEqual(ago(HOUR));
		expect(dataStatus.value.problem).toBeNull();
	});

	it("is used when the answer has an unreadable date", async () => {
		await start((signal) => {
			const answer = server(HOUR, 0)(signal) as Response;
			answer.headers.set("date", "soon");
			return answer;
		});
		await pass(5 * SECOND);
		expect(fetching).toHaveBeenCalledTimes(2);
	});

	it("does not reload a challenged page with fresh data", async () => {
		await start(server(HOUR, 0));
		await refresh(server(HOUR, 0, challenge));
		await pass(10 * MINUTE);
		await refresh(server(HOUR, 0, challenge));
		await show("visible");
		expect(reload).not.toHaveBeenCalled();
		await pass(1);
		await show("visible");
		expect(reload).toHaveBeenCalledTimes(1);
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
