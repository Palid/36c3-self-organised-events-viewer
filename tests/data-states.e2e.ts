import { createHash } from "node:crypto";
import {
	createServer,
	request as forward,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import { type Locator, type Page, webkit } from "@playwright/test";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import { expect, NOON, openApp, test as base } from "./support/app";
import { PREVIEW_PORT, PREVIEW_URL } from "./support/servers";

interface Exchange {
	request: IncomingMessage;
	response: ServerResponse;
}
type Answer = (exchange: Exchange) => void;

const FIRST_TITLE = "Textile Hacking: An introduction";
const NEW_TITLE = "Textile Hacking: moved to the big room";
const NO_ANSWER = "The schedule server did not answer. Try again in a minute.";
const FAILED_HEAD = "Sessions could not be loaded";
const MINUTE = 60_000;

const berlin = (time: string, day = 27): Date =>
	new Date(`2026-12-${day}T${time}:00+01:00`);

// A server between the browser and the preview: it can pause, cut off and confirm answers, which routed answers cannot.
let answer: Answer;
let exchanges: Exchange[] = [];
let pageLoads = 0;
let port = 0;
// The true time minus the time of this machine. The device's clock can differ from it.
let ahead = 0;

const server = createServer((request, response) => {
	if (request.url?.startsWith("/api/sessions")) {
		const exchange = { request, response };
		// Without this, Node adds the real time, which the app compares with the made-up times.
		response.sendDate = false;
		exchanges.push(exchange);
		answer(exchange);
		return;
	}
	if (request.headers.accept?.includes("text/html")) pageLoads += 1;
	const { method, headers } = request;
	forward(`${PREVIEW_URL}${request.url}`, { method, headers }, (page) => {
		response.writeHead(page.statusCode ?? 502, page.headers);
		page.pipe(response);
	})
		.on("error", () => response.destroy())
		.end();
});

const test = base.extend({
	baseURL: async ({ browserName: _ }, use) => {
		await use(`http://127.0.0.1:${port}`);
	},
});

test.use({
	allowedErrors:
		/^Failed to load resource: .*\/api\/sessions\)$|^Fetch API cannot load .*\/api\/sessions due to access control checks/,
});

test.beforeAll(async ({ browserName: _ }, { parallelIndex }) => {
	port = PREVIEW_PORT + 2 + parallelIndex;
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject).listen(port, "127.0.0.1", resolve);
	});
});

test.afterAll(async () => {
	await new Promise((resolve) => {
		server.close(resolve);
		server.closeAllConnections();
	});
});

test.beforeEach(async ({ page }) => {
	answer = stall;
	exchanges = [];
	pageLoads = 0;
	await page.clock.install({ time: NOON });
	ahead = Date.parse(NOON) - Date.now();
});

test.afterEach(() => {
	for (const { request } of exchanges)
		expect(request.url).toBe("/api/sessions");
});

async function setTime(page: Page, time: Date): Promise<void> {
	await page.clock.setSystemTime(time);
	ahead = time.getTime() - Date.now();
}

async function pass(page: Page, time: number): Promise<void> {
	// First, because a request that this sets off is answered at once.
	ahead += time;
	await page.clock.fastForward(time);
}

const stall: Answer = () => {};
// Chromium repeats a request whose connection closes without an answer, so do not count these.
const cutOff: Answer = ({ response }) => response.destroy();

const withTitle = (title: string) => ({
	...sample,
	sessions: sample.sessions.map((session) =>
		session.title === FIRST_TITLE ? { ...session, title } : session,
	),
});
const SKIPPED = [
	{ label: "Entry 17", reason: "no title" },
	{ label: "Night workshop", reason: "ends before it starts" },
];

interface Made {
	at: Date;
	times?: Record<string, string>;
	more?: Record<string, string>;
}

const tagOf = (body: string): string =>
	`"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`;

// As the CDN sends it: Date is the time the copy was made, and only Age tells how old it is.
function goodHeaders(body: string, { at, times, more }: Made) {
	// Half a minute later, so that whole seconds in Age never change the minute shown.
	const madeAt = at.getTime() + MINUTE / 2;
	const age = Math.max(0, Math.floor((Date.now() + ahead - madeAt) / 1000));
	const date = new Date(madeAt);
	return {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "public, max-age=0, must-revalidate",
		ETag: tagOf(body),
		...(times ?? {
			Age: String(age),
			Date: date.toUTCString(),
			"X-Generated-At": date.toISOString(),
		}),
		...more,
	};
}

const KEPT_WHEN_UNCHANGED = ["ETag", "Age", "Date", "Cache-Control"];

const good =
	(payload: unknown, made: Made): Answer =>
	({ request, response }) => {
		const body = JSON.stringify(payload);
		const headers = goodHeaders(body, made);
		if (request.headers["if-none-match"]?.replace("W/", "") === tagOf(body)) {
			const kept = Object.entries(headers).filter(([name]) =>
				KEPT_WHEN_UNCHANGED.includes(name),
			);
			response.writeHead(304, Object.fromEntries(kept)).end();
		} else {
			response.writeHead(200, headers).end(body);
		}
	};

const status =
	(code: number, headers: Record<string, string> = {}, body = ""): Answer =>
	({ response }) => {
		response.writeHead(code, headers).end(body);
	};

const FIREWALL_PAGE = "<!doctype html><title>Checking your browser</title>";
const challenge = status(
	429,
	{ "Content-Type": "text/html", "x-vercel-mitigated": "challenge" },
	FIREWALL_PAGE,
);

const cutOffHalfway: Answer = ({ response }) => {
	const body = JSON.stringify(withTitle(NEW_TITLE));
	response.writeHead(200, {
		...goodHeaders(body, { at: berlin("12:04") }),
		"Content-Length": Buffer.byteLength(body),
	});
	response.write(body.slice(0, body.length / 2), () => response.destroy());
};

const stopHalfway: Answer = ({ response }) => {
	const body = JSON.stringify(withTitle(NEW_TITLE));
	response.writeHead(200, goodHeaders(body, { at: berlin("12:04") }));
	response.write(body.slice(0, body.length / 2));
};

const piecesOf = (text: string, count: number): string[] => {
	const size = Math.ceil(text.length / count);
	return Array.from({ length: count }, (_, i) =>
		text.slice(i * size, (i + 1) * size),
	);
};

const slow =
	(payload: unknown, made: Made): Answer =>
	({ response }) => {
		const body = JSON.stringify(payload);
		const pieces = piecesOf(body, 8);
		response.writeHead(200, goodHeaders(body, made));
		const timer = setInterval(() => {
			const piece = pieces.shift();
			if (piece !== undefined) response.write(piece);
			else {
				clearInterval(timer);
				response.end();
			}
		}, 100);
		response.on("close", () => clearInterval(timer));
	};

const [firstSession, ...otherSessions] = sample.sessions;
const { languages: _languages, ...withoutLanguages } = firstSession ?? {
	languages: [],
};
const MALFORMED = {
	"an empty entry instead of a session": { ...sample, sessions: [null] },
	"a session without languages": {
		...sample,
		sessions: [withoutLanguages, ...otherSessions],
	},
	"a session with an unreadable date": {
		...sample,
		sessions: [{ ...firstSession, start: "soon" }, ...otherSessions],
	},
};
const INVALID = {
	...MALFORMED,
	"no sessions": { ...sample, sessions: [] },
	"another shape": { error: "none" },
};

const session = (page: Page, title: string): Locator =>
	page.getByRole("button", { name: title, exact: true });
const message = (page: Page, text: string): Locator =>
	page.getByRole("status").filter({ hasText: text });
const problems = (page: Page): Locator =>
	page
		.getByRole("status")
		.filter({ hasText: /could not be|You are offline|has to be reloaded/ });

async function press(notice: Locator, name: string): Promise<void> {
	await notice.getByRole("button", { name }).click();
}

async function expectFooter(page: Page, text: string): Promise<void> {
	const phone = (page.viewportSize()?.width ?? 0) < 1080;
	if (phone) await page.getByRole("button", { name: /^Filters/ }).click();
	await expect(page.getByText(text, { exact: true })).toBeVisible();
	if (phone) {
		await page
			.getByRole("dialog", { name: "Filters" })
			.getByRole("button", { name: /^Show \d+ sessions?$/ })
			.click();
	}
}

async function expectStored(page: Page, at: Date): Promise<void> {
	await expect
		.poll(() =>
			page.evaluate(async () => {
				const cache = await caches.open("sessions-data-v1");
				const [copy, confirmed] = await Promise.all([
					cache.match("/api/sessions"),
					cache.match("/api/sessions/confirmed-at"),
				]);
				return (
					copy?.headers.get("etag") === confirmed?.headers.get("etag") &&
					confirmed?.headers.get("x-generated-at")?.slice(0, 16)
				);
			}),
		)
		.toBe(at.toISOString().slice(0, 16));
}

async function openWithStoredCopy(
	page: Page,
	at = berlin("11:40"),
	first = good,
): Promise<void> {
	await setTime(page, new Date(at.getTime() + MINUTE));
	answer = first(sample, { at });
	await openApp(page);
	await expect(session(page, FIRST_TITLE)).toBeVisible();
	await expectStored(page, at);
	await setTime(page, new Date(NOON));
}

async function comeBack(page: Page): Promise<void> {
	await page.evaluate(() => {
		document.dispatchEvent(new Event("visibilitychange"));
	});
}

// Requests the page sent earlier have reached the server once this one is answered.
async function roundTrip(page: Page): Promise<void> {
	await page.evaluate(() => fetch("/manifest.webmanifest").then(() => null));
}

const requests = (): number => exchanges.length;
const loads = (): number => pageLoads;

test.describe("first visit", () => {
	test("shows that it is loading until the sessions arrive", async ({
		page,
	}) => {
		await openApp(page);
		await expect(message(page, "Loading sessions")).toBeVisible();
		await expect.poll(requests).toBe(1);
		await expect(session(page, FIRST_TITLE)).toHaveCount(0);

		for (const exchange of exchanges)
			good(sample, { at: berlin("12:04") })(exchange);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(message(page, "Loading sessions")).toHaveCount(0);
		await expect(problems(page)).toHaveCount(0);
		await expectFooter(page, "70 sessions · data from 12:04");
	});

	const failures: [string, Answer, string][] = [
		["offline", cutOff, "You are offline. Connect and try again."],
		[
			"cut off halfway",
			cutOffHalfway,
			"You are offline. Connect and try again.",
		],
		["answered with 502", status(502, {}, '{"error":"timeout"}'), NO_ANSWER],
		["answered with 500", status(500), NO_ANSWER],
		["answered with 404", status(404), NO_ANSWER],
		...Object.entries(INVALID).map(
			([what, payload]): [string, Answer, string] => [
				`answered with ${what}`,
				good(payload, { at: berlin("12:04") }),
				NO_ANSWER,
			],
		),
	];
	for (const [how, broken, text] of failures) {
		test(`${how}: says so, and "Try again" loads the sessions`, async ({
			page,
		}) => {
			answer = broken;
			await openApp(page);
			const notice = message(page, FAILED_HEAD);
			await expect(notice).toContainText(text);
			await expect(message(page, "Loading sessions")).toHaveCount(0);
			const before = requests();

			answer = good(sample, { at: berlin("12:04") });
			await press(notice, "Try again");
			await expect(session(page, FIRST_TITLE)).toBeVisible();
			await expect(problems(page)).toHaveCount(0);
			expect(requests()).toBe(before + 1);
		});
	}

	const challenges: [string, Answer][] = [
		["429 and its header", challenge],
		["429 alone", status(429)],
		[
			"another status and its header",
			status(403, { "x-vercel-mitigated": "deny" }),
		],
		[
			"a page instead of the sessions",
			status(200, { "Content-Type": "text/html" }, FIREWALL_PAGE),
		],
	];
	for (const [how, blocked] of challenges) {
		test(`challenged with ${how}: "Reload" loads the page again`, async ({
			page,
		}) => {
			answer = blocked;
			await openApp(page);
			const notice = message(page, FAILED_HEAD);
			await expect(notice).toContainText(
				"This page has to be reloaded before it can fetch the schedule.",
			);
			expect(pageLoads).toBe(1);

			answer = good(sample, { at: berlin("12:04") });
			await press(notice, "Reload");
			await expect(session(page, FIRST_TITLE)).toBeVisible();
			expect(pageLoads).toBe(2);
			expect(requests()).toBe(2);
		});
	}

	test("a partial answer shows its sessions and lists the missing ones", async ({
		page,
	}) => {
		answer = good({ ...sample, skipped: SKIPPED }, { at: berlin("12:04") });
		await openApp(page);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		const notice = message(
			page,
			"2 sessions could not be read and are missing.",
		);
		await expectFooter(
			page,
			"70 sessions · data from 12:04 · 2 could not be read",
		);

		await press(notice, "Show which");
		const list = page.getByRole("dialog", {
			name: "Sessions that could not be read",
		});
		await expect(list).toContainText(
			"The schedule lists these entries, but this app cannot show them.",
		);
		await expect(list.getByRole("listitem")).toHaveText([
			"Entry 17: no title",
			"Night workshop: ends before it starts",
		]);
		await list.getByRole("button", { name: "Close" }).click();
		await expect(list).toBeHidden();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
	});

	test("an unchanged answer fills the page when only the browser still has the sessions", async ({
		page,
	}) => {
		await openWithStoredCopy(page, berlin("12:03"));
		await page.evaluate(() => caches.delete("sessions-data-v1"));
		answer = good(sample, { at: berlin("12:04") });
		await page.reload();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
		expect(exchanges.at(-1)?.response.statusCode).toBe(304);
	});
});

test.describe("with a stored copy", () => {
	test("shows the copy at once, then the new sessions", async ({ page }) => {
		await openWithStoredCopy(page);
		answer = stall;
		await page.reload();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(message(page, "Loading sessions")).toHaveCount(0);
		await expect.poll(requests).toBe(2);
		await expectFooter(page, "70 sessions · data from 11:40");

		for (const exchange of exchanges.slice(1))
			good(withTitle(NEW_TITLE), { at: berlin("12:04") })(exchange);
		await expect(session(page, NEW_TITLE)).toBeVisible();
		await expect(session(page, FIRST_TITLE)).toHaveCount(0);
		await expect(problems(page)).toHaveCount(0);
		await expectFooter(page, "70 sessions · data from 12:04");
	});

	test("an unchanged answer keeps the sessions and confirms their time", async ({
		page,
	}) => {
		await openWithStoredCopy(page);
		answer = good(sample, { at: berlin("12:04") });
		await page.reload();
		await expectStored(page, berlin("12:04"));
		expect(exchanges.at(-1)?.response.statusCode).toBe(304);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
		await expectFooter(page, "70 sessions · data from 12:04");

		answer = cutOff;
		await page.reload();
		await expect(
			message(page, "You are offline. Showing data from 12:04."),
		).toBeVisible();
	});

	test("stored sessions replace the failure screen when storage is slow", async ({
		page,
	}) => {
		await openWithStoredCopy(page);
		await page.addInitScript(() => {
			const { match } = Cache.prototype;
			const ready = new Promise((resolve) => {
				addEventListener("storage-ready", resolve);
			});
			Cache.prototype.match = async function (...request) {
				await ready;
				return match.apply(this, request);
			};
		});
		answer = cutOff;
		await page.reload();
		await expect(
			page.getByRole("heading", { name: FAILED_HEAD }),
		).toBeVisible();
		await page.evaluate(() => dispatchEvent(new Event("storage-ready")));
		const notice = message(page, "You are offline. Showing data from 11:40.");
		await expect(notice).toBeVisible();
		await expect(session(page, FIRST_TITLE)).toBeVisible();

		answer = good(sample, { at: berlin("12:04") });
		await press(notice, "Try again");
		await expect(problems(page)).toHaveCount(0);
		expect(exchanges.at(-1)?.response.statusCode).toBe(304);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
	});

	test("unchanged answers keep the sessions fresh for longer than 10 minutes", async ({
		page,
	}) => {
		await openWithStoredCopy(page, berlin("12:04"));
		for (const time of ["12:09", "12:14", "12:19"]) {
			answer = good(sample, { at: berlin(time) });
			await pass(page, 5 * MINUTE);
			await expectStored(page, berlin(time));
			await expect(problems(page)).toHaveCount(0);
		}
		await expectFooter(page, "70 sessions · data from 12:19");
		expect(exchanges.map(({ response }) => response.statusCode)).toEqual([
			200, 304, 304, 304,
		]);
		expect(exchanges.at(-1)?.response.hasHeader("x-generated-at")).toBe(false);
	});

	for (const [kind, mark] of [
		["strong", ""],
		["weak", "W/"],
	]) {
		test(`the first request after a reload carries the ${kind} tag as it came`, async ({
			page,
		}) => {
			const tag = `${mark}${tagOf(JSON.stringify(sample))}`;
			// Not stored by the browser, so only the app can send the tag.
			const more = { ETag: tag, "Cache-Control": "no-store" };
			await openWithStoredCopy(page, berlin("11:40"), (payload, made) =>
				good(payload, { ...made, more }),
			);
			answer = good(sample, { at: berlin("12:04") });
			await page.reload();
			await expectStored(page, berlin("12:04"));
			expect(exchanges[1]?.request.headers["if-none-match"]).toBe(tag);
			expect(exchanges[1]?.response.statusCode).toBe(304);
			await expect(session(page, FIRST_TITLE)).toBeVisible();
			await expect(problems(page)).toHaveCount(0);

			answer = cutOff;
			await page.reload();
			await expect(
				message(page, "You are offline. Showing data from 12:04."),
			).toBeVisible();
		});
	}

	const STALE = "The schedule could not be refreshed. Showing data from 11:40.";
	const failures: [string, Answer, string][] = [
		["offline", cutOff, "You are offline. Showing data from 11:40."],
		[
			"cut off halfway",
			cutOffHalfway,
			"You are offline. Showing data from 11:40.",
		],
		["answered with 502", status(502, {}, '{"error":"timeout"}'), STALE],
		...Object.entries(INVALID).map(
			([what, payload]): [string, Answer, string] => [
				`answered with ${what}`,
				good(payload, { at: berlin("12:04") }),
				STALE,
			],
		),
	];
	for (const [how, broken, text] of failures) {
		test(`${how}: keeps the copy, says so, and "Try again" refreshes it`, async ({
			page,
		}) => {
			await openWithStoredCopy(page);
			answer = broken;
			await page.reload();
			await expect(message(page, text)).toBeVisible();
			await expect(session(page, FIRST_TITLE)).toBeVisible();
			await expectFooter(page, "70 sessions · data from 11:40, not refreshed");

			answer = cutOff;
			await page.reload();
			const notice = message(page, "You are offline. Showing data from 11:40.");
			await expect(notice).toBeVisible();
			await expect(session(page, FIRST_TITLE)).toBeVisible();

			answer = good(withTitle(NEW_TITLE), { at: berlin("12:04") });
			await press(notice, "Try again");
			await expect(session(page, NEW_TITLE)).toBeVisible();
			await expect(problems(page)).toHaveCount(0);
			await expectFooter(page, "70 sessions · data from 12:04");
		});
	}

	test("challenged: keeps the copy, and the notice reloads the page", async ({
		page,
	}) => {
		await openWithStoredCopy(page);
		answer = challenge;
		await page.reload();
		const notice = message(page, STALE);
		await expect(notice).toBeVisible();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		expect(pageLoads).toBe(2);

		answer = good(withTitle(NEW_TITLE), { at: berlin("12:04") });
		await press(notice, "Reload");
		await expect(session(page, NEW_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
		expect(pageLoads).toBe(3);
	});

	test("a partial answer replaces the copy and stays with its notice", async ({
		page,
	}) => {
		await openWithStoredCopy(page);
		answer = good(
			{ ...withTitle(NEW_TITLE), skipped: SKIPPED.slice(0, 1) },
			{ at: berlin("12:04") },
		);
		await page.reload();
		await expect(session(page, NEW_TITLE)).toBeVisible();
		const partial = message(
			page,
			"1 session could not be read and is missing.",
		);
		await expect(partial).toBeVisible();
		await expectStored(page, berlin("12:04"));

		answer = cutOff;
		await page.reload();
		await expect(
			message(page, "You are offline. Showing data from 12:04."),
		).toBeVisible();
		await expect(partial).toBeVisible();
		await expect(session(page, NEW_TITLE)).toBeVisible();
	});

	for (const [what, payload] of Object.entries(MALFORMED)) {
		test.describe(`that holds ${what}`, () => {
			test.beforeEach(async ({ page }) => {
				await page.goto("/manifest.webmanifest");
				await page.evaluate(async (body) => {
					const cache = await caches.open("sessions-data-v1");
					await cache.put(
						"/api/sessions",
						new Response(body, {
							headers: {
								etag: '"planted"',
								"x-generated-at": "2026-12-27T10:40:00.000Z",
							},
						}),
					);
				}, JSON.stringify(payload));
			});

			test("loads the sessions from the network", async ({ page }) => {
				answer = good(sample, { at: berlin("12:04") });
				await openApp(page);
				await expect(session(page, FIRST_TITLE)).toBeVisible();
				await expect(problems(page)).toHaveCount(0);
			});

			test("does not hang on the loading screen while offline", async ({
				page,
			}) => {
				answer = cutOff;
				await openApp(page);
				const notice = message(page, FAILED_HEAD);
				await expect(notice).toContainText(
					"You are offline. Connect and try again.",
				);
				answer = good(sample, { at: berlin("12:04") });
				await press(notice, "Try again");
				await expect(session(page, FIRST_TITLE)).toBeVisible();
			});
		});
	}
});

test.describe("automatic reload after a challenge", () => {
	test("happens once in 10 minutes, never in a loop", async ({ page }) => {
		answer = challenge;
		await openApp(page);
		const notice = message(page, FAILED_HEAD);
		await expect(notice).toBeVisible();
		expect(pageLoads).toBe(1);

		await comeBack(page);
		await expect.poll(loads).toBe(2);
		await expect.poll(requests).toBe(2);
		await expect(notice).toBeVisible();

		for (let time = 0; time < 3; time += 1) {
			await comeBack(page);
			await roundTrip(page);
		}
		await pass(page, 9 * MINUTE);
		await comeBack(page);
		await roundTrip(page);
		await expect(notice).toBeVisible();
		expect(pageLoads).toBe(2);

		await pass(page, MINUTE);
		await comeBack(page);
		await expect.poll(loads).toBe(3);
		await expect(notice).toBeVisible();
		await comeBack(page);
		await roundTrip(page);
		expect(pageLoads).toBe(3);
	});

	test("waits until the sessions on screen are older than 10 minutes", async ({
		page,
	}) => {
		await openWithStoredCopy(page, berlin("12:04"));
		answer = challenge;
		await pass(page, 5 * MINUTE);
		await expect(message(page, "Showing data from 12:04.")).toBeVisible();
		await comeBack(page);
		await roundTrip(page);
		expect(pageLoads).toBe(1);

		await pass(page, 5 * MINUTE);
		await comeBack(page);
		await expect.poll(loads).toBe(2);
		await expect(message(page, "Showing data from 12:04.")).toBeVisible();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
	});
});

test.describe("refreshing an open page", () => {
	test.beforeEach(async ({ page }) => {
		await openWithStoredCopy(page, berlin("12:04"));
	});

	test("asks again every 5 minutes and recovers by itself", async ({
		page,
	}) => {
		answer = status(502);
		await pass(page, 5 * MINUTE);
		await expect(
			message(
				page,
				"The schedule could not be refreshed. Showing data from 12:04.",
			),
		).toBeVisible();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		expect(requests()).toBe(2);

		answer = good(withTitle(NEW_TITLE), { at: berlin("12:14") });
		await pass(page, 5 * MINUTE);
		await expect(session(page, NEW_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
		expect(requests()).toBe(3);
	});

	test("asks again on return to the tab, but not within a minute", async ({
		page,
	}) => {
		answer = good(withTitle(NEW_TITLE), { at: berlin("12:05") });
		await pass(page, MINUTE / 2);
		await comeBack(page);
		await roundTrip(page);
		expect(requests()).toBe(1);

		await pass(page, MINUTE / 2 + 1000);
		await comeBack(page);
		await expect(session(page, NEW_TITLE)).toBeVisible();
		expect(requests()).toBe(2);
	});

	test("asks nothing while the tab is hidden", async ({ page }) => {
		const setVisibility = (state: string) =>
			page.evaluate((value) => {
				Object.defineProperty(document, "visibilityState", {
					value,
					configurable: true,
				});
				document.dispatchEvent(new Event("visibilitychange"));
			}, state);
		answer = good(withTitle(NEW_TITLE), { at: berlin("12:09") });
		await setVisibility("hidden");
		await pass(page, 6 * MINUTE);
		await roundTrip(page);
		expect(requests()).toBe(1);

		await setVisibility("visible");
		await expect(session(page, NEW_TITLE)).toBeVisible();
	});

	test("notices a lost connection and refreshes when it is back", async ({
		page,
		context,
	}) => {
		await context.setOffline(true);
		await pass(page, 5 * MINUTE);
		await expect(
			message(page, "You are offline. Showing data from 12:04."),
		).toBeVisible();

		answer = good(withTitle(NEW_TITLE), { at: berlin("12:09") });
		await context.setOffline(false);
		await expect(session(page, NEW_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
	});

	test("ignores older sessions, but the connection problem is over", async ({
		page,
	}) => {
		answer = status(502);
		await pass(page, 5 * MINUTE);
		const notice = message(page, "The schedule could not be refreshed.");
		await expect(notice).toBeVisible();

		answer = good(withTitle(NEW_TITLE), {
			at: berlin("12:02"),
		});
		await press(notice, "Try again");
		await expect(problems(page)).toHaveCount(0);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(session(page, NEW_TITLE)).toHaveCount(0);
		await expectFooter(page, "70 sessions · data from 12:04");

		answer = cutOff;
		await page.reload();
		await expect(
			message(page, "You are offline. Showing data from 12:04."),
		).toBeVisible();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
	});
});

test.describe("the age of the sessions", () => {
	const OLD: Made = { at: berlin("08:00") };

	async function checkAfter(page: Page, seconds: number): Promise<void> {
		const before = requests();
		await roundTrip(page);
		await pass(page, seconds * 1000);
		await expect.poll(requests).toBe(before + 1);
	}

	test("an old answer is checked again after 5 seconds and replaced", async ({
		page,
	}) => {
		answer = good(sample, OLD);
		await openApp(page);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		answer = good(withTitle(NEW_TITLE), { at: berlin("12:04") });
		await checkAfter(page, 5);
		await expect(session(page, NEW_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
		await roundTrip(page);
		await pass(page, MINUTE);
		await roundTrip(page);
		expect(requests()).toBe(2);
	});

	test("the checks go on until the first new answer", async ({ page }) => {
		answer = good(sample, OLD);
		await openApp(page);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await checkAfter(page, 5);
		answer = good(withTitle(NEW_TITLE), { at: berlin("12:04") });
		await checkAfter(page, 15);
		await expect(session(page, NEW_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
		await roundTrip(page);
		await pass(page, MINUTE);
		await roundTrip(page);
		expect(requests()).toBe(3);
	});

	test("an answer that stays old gets three checks, then a notice", async ({
		page,
	}) => {
		answer = good(sample, OLD);
		await openApp(page);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await checkAfter(page, 5);
		await checkAfter(page, 15);
		await roundTrip(page);
		await expect(problems(page)).toHaveCount(0);
		await checkAfter(page, 40);
		await expect(
			message(
				page,
				"The schedule could not be refreshed. Showing data from 08:00.",
			),
		).toBeVisible();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await pass(page, MINUTE);
		await roundTrip(page);
		expect(requests()).toBe(4);
	});

	test('"Try again" shows that it is working until the last check', async ({
		page,
	}) => {
		await openWithStoredCopy(page);
		answer = status(502);
		await page.reload();
		const notice = message(page, "The schedule could not be refreshed.");
		await expect(notice).toBeVisible();

		answer = good(withTitle(NEW_TITLE), { at: berlin("11:45") });
		await press(notice, "Try again");
		await expect(session(page, NEW_TITLE)).toBeVisible();
		for (const seconds of [5, 15, 40]) {
			await expect(
				notice.getByRole("button", { name: "Loading sessions" }),
			).toBeVisible();
			await checkAfter(page, seconds);
		}
		await expect(
			notice.getByRole("button", { name: "Try again" }),
		).toBeVisible();
		await expect(notice).toContainText("Showing data from 11:45.");
	});

	test("a device clock 20 minutes fast causes no notice", async ({ page }) => {
		await page.clock.setSystemTime(berlin("12:25"));
		answer = good(sample, { at: berlin("12:04") });
		await openApp(page);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await roundTrip(page);
		await pass(page, MINUTE);
		await roundTrip(page);
		await expect(problems(page)).toHaveCount(0);
		await expectFooter(page, "70 sessions · data from 12:24");
		expect(requests()).toBe(1);
	});

	test("a device clock 20 minutes slow does not hide old sessions", async ({
		page,
	}) => {
		await page.clock.setSystemTime(berlin("11:45"));
		answer = good(sample, { at: berlin("11:50") });
		await openApp(page);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		for (const seconds of [5, 15, 40]) await checkAfter(page, seconds);
		await expect(
			message(
				page,
				"The schedule could not be refreshed. Showing data from 11:30.",
			),
		).toBeVisible();
	});

	const withoutAge: [string, Record<string, string>, number][] = [
		[
			"old by its Date header is checked again",
			{
				Date: berlin("12:25").toUTCString(),
				"X-Generated-At": berlin("12:04").toISOString(),
			},
			2,
		],
		[
			"new by its Date header is not checked again",
			{
				Date: berlin("11:41").toUTCString(),
				"X-Generated-At": berlin("11:40").toISOString(),
			},
			1,
		],
		[
			"old by the device clock is checked again",
			{ "X-Generated-At": berlin("11:40").toISOString() },
			2,
		],
		["without any time counts as new", {}, 1],
	];
	for (const [what, times, count] of withoutAge) {
		test(`an answer without Age, ${what}`, async ({ page }) => {
			answer = good(sample, { at: berlin("12:04"), times });
			await openApp(page);
			await expect(session(page, FIRST_TITLE)).toBeVisible();
			await roundTrip(page);
			await pass(page, 5000);
			await expect.poll(requests).toBe(count);
			await roundTrip(page);
			expect(requests()).toBe(count);
			await expect(problems(page)).toHaveCount(0);
		});
	}
});

test("asks for the sessions without a query string", async ({ page }) => {
	const plain = (count: number) =>
		expect
			.poll(() => exchanges.map(({ request }) => request.url))
			.toEqual(Array(count).fill("/api/sessions"));
	answer = status(502);
	await openApp(page, "?view=table&q=chaos");
	await plain(1);
	answer = challenge;
	await press(message(page, FAILED_HEAD), "Try again");
	await plain(2);
	await expect(message(page, "This page has to be reloaded")).toBeVisible();
	await comeBack(page);
	await plain(3);
	expect(pageLoads).toBe(2);
});

test.describe("a slow connection", () => {
	test("a first request without an answer is given up after 110 seconds", async ({
		page,
	}) => {
		await openApp(page);
		await expect.poll(requests).toBe(1);
		await page.clock.pauseAt(new Date(Date.parse(NOON) + 100_000));
		await roundTrip(page);
		await expect(message(page, "Loading sessions")).toBeVisible();

		await page.clock.runFor(30_000);
		const notice = message(page, FAILED_HEAD);
		await expect(notice).toContainText(NO_ANSWER);
		answer = good(sample, { at: berlin("12:05") });
		await press(notice, "Try again");
		await expect(session(page, FIRST_TITLE)).toBeVisible();
	});

	test("a first request that hangs is replaced when the connection comes back", async ({
		page,
	}) => {
		await openApp(page);
		await expect.poll(requests).toBe(1);
		await pass(page, 20_000);
		await roundTrip(page);
		await expect(message(page, "Loading sessions")).toBeVisible();
		expect(requests()).toBe(1);

		answer = good(sample, { at: berlin("12:05") });
		await page.evaluate(() => {
			dispatchEvent(new Event("online"));
		});
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
		expect(requests()).toBe(2);
	});

	test("a download that stops halfway is given up and the copy stays", async ({
		page,
	}) => {
		await openWithStoredCopy(page);
		answer = stopHalfway;
		await page.reload();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect.poll(requests).toBe(2);
		await roundTrip(page);
		await expect(problems(page)).toHaveCount(0);

		await pass(page, 56_000);
		const notice = message(
			page,
			"The schedule could not be refreshed. Showing data from 11:40.",
		);
		await expect(notice).toBeVisible();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		answer = good(withTitle(NEW_TITLE), { at: berlin("12:05") });
		await press(notice, "Try again");
		await expect(session(page, NEW_TITLE)).toBeVisible();
	});

	test("a download that keeps moving succeeds, however long it takes", async ({
		page,
	}) => {
		await page.addInitScript(() => {
			const { read } = ReadableStreamDefaultReader.prototype;
			let bytes = 0;
			const readAndCount = async function (this: ReadableStreamDefaultReader) {
				const result = await read.call(this);
				bytes += result.value?.length ?? 0;
				document.documentElement.dataset.received = String(bytes);
				return result;
			};
			Object.assign(ReadableStreamDefaultReader.prototype, {
				read: readAndCount,
			});
		});
		await openApp(page);
		await expect.poll(requests).toBe(1);
		const body = JSON.stringify(sample);
		const download = exchanges[0]?.response;
		download?.writeHead(200, goodHeaders(body, { at: berlin("12:04") }));
		let sent = 0;
		for (const piece of piecesOf(body, 5)) {
			download?.write(piece);
			sent += Buffer.byteLength(piece);
			await expect(page.locator("html")).toHaveAttribute(
				"data-received",
				String(sent),
			);
			await expect(message(page, "Loading sessions")).toBeVisible();
			await pass(page, 40_000);
		}
		download?.end();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
		expect(requests()).toBe(1);
	});

	for (const stored of [false, true]) {
		test(`"Try again" ${stored ? "in the notice" : "without sessions"} shows that it is working`, async ({
			page,
		}) => {
			if (stored) await openWithStoredCopy(page);
			answer = status(502);
			if (stored) await page.reload();
			else await openApp(page);
			const notice = message(
				page,
				stored ? "The schedule could not be refreshed." : FAILED_HEAD,
			);
			await expect(notice).toBeVisible();
			answer = stall;
			const before = requests();
			await press(notice, "Try again");
			await expect.poll(requests).toBe(before + 1);
			await expect(
				notice.getByRole("button", { name: "Loading sessions" }),
			).toHaveAttribute("aria-disabled", "true");

			for (const exchange of exchanges.slice(before)) status(502)(exchange);
			await expect(
				notice.getByRole("button", { name: "Try again" }),
			).toHaveAttribute("aria-disabled", "false");
		});
	}
});

test.describe("the day and the clock", () => {
	test("a finished day says so and can show its sessions", async ({ page }) => {
		await setTime(page, berlin("05:30", 28));
		answer = good(sample, { at: berlin("05:29", 28) });
		await openApp(page);
		await expect(
			page.getByRole("heading", { name: "Day 1 is over" }),
		).toBeVisible();
		await expect(
			page.getByText("All of its sessions have finished."),
		).toBeVisible();
		await expect(session(page, FIRST_TITLE)).toHaveCount(0);
		await page.getByRole("button", { name: "Show finished sessions" }).click();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(page.getByRole("heading", { name: "Finished" })).toBeVisible();
	});

	test("a day that has not started begins with its first sessions", async ({
		page,
	}) => {
		await setTime(page, berlin("08:00"));
		answer = good(sample, { at: berlin("07:59") });
		await openApp(page);
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(
			page.getByRole("main").getByRole("heading", { level: 2 }).first(),
		).toHaveText("11:30");
		await expect(page.getByRole("heading", { name: "On now" })).toHaveCount(0);
	});

	test("a day without sessions leads to a day that has some", async ({
		page,
	}) => {
		answer = good(sample, { at: berlin("12:04") });
		await openApp(page);
		await page.getByRole("button", { name: /^Day 4/ }).click();
		await expect(
			page.getByText("The schedule has no sessions on Day 4."),
		).toBeVisible();
		await page.getByRole("button", { name: "Go to Day 1" }).click();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(page.getByRole("button", { name: /^Day 1/ })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
	});

	for (const opened of [false, true]) {
		test(`a clock tick keeps the place and the ${opened ? "opened" : "folded"} sessions on now`, async ({
			page,
		}) => {
			answer = good(sample, { at: berlin("12:04") });
			await openApp(page);
			const more = page.getByRole("button", { name: /^Show \d+ more on now/ });
			await expect(more).toBeVisible();
			if (opened) await more.click();
			await expect(page.getByText("in 5 min", { exact: true })).toHaveCount(1);
			const row = session(page, FIRST_TITLE);
			await row.scrollIntoViewIfNeeded();
			const place = await row.boundingBox();

			await pass(page, 1.5 * MINUTE);
			await expect(page.getByText(/^in [34] min$/)).toHaveCount(1);
			await expect(more).toHaveCount(opened ? 0 : 1);
			expect(await row.boundingBox()).toEqual(place);
		});
	}
});

test.describe("WebKit", () => {
	// Cache Storage survives a reload only in a context with a profile of its own.
	const webkitTest = test.extend({
		context: async ({ baseURL }, use) => {
			const context = await webkit.launchPersistentContext("", {
				baseURL: String(baseURL),
				viewport: { width: 390, height: 844 },
				deviceScaleFactor: 2,
				hasTouch: true,
				serviceWorkers: "block",
			});
			await use(context);
			await context.close();
		},
	});
	webkitTest.skip(
		({ hasTouch }) => !hasTouch,
		"WebKit is tested with the phone layout",
	);

	webkitTest("keeps the copy when the answers are broken", async ({ page }) => {
		await openWithStoredCopy(page);
		answer = good(MALFORMED["a session without languages"], {
			at: berlin("12:04"),
		});
		await page.reload();
		await expect(
			message(
				page,
				"The schedule could not be refreshed. Showing data from 11:40.",
			),
		).toBeVisible();
		await expect(session(page, FIRST_TITLE)).toBeVisible();

		answer = cutOff;
		await page.reload();
		const notice = message(page, "You are offline. Showing data from 11:40.");
		await expect(notice).toBeVisible();
		answer = good(withTitle(NEW_TITLE), { at: berlin("12:04") });
		await press(notice, "Try again");
		await expect(session(page, NEW_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
	});

	for (const round of [1, 2, 3]) {
		webkitTest(
			`recovers from a stalled request after a slow download, round ${round}`,
			async ({ page }) => {
				await openWithStoredCopy(page, berlin("11:56"), slow);

				answer = stall;
				await page.reload();
				await expect.poll(requests).toBe(2);
				await expect(session(page, FIRST_TITLE)).toBeVisible();
				await pass(page, 111_000);
				const notice = message(page, "Showing data from 11:56.");
				await expect(notice).toBeVisible();

				answer = good(withTitle(NEW_TITLE), { at: berlin("12:05") });
				await press(notice, "Try again");
				await expect(session(page, NEW_TITLE)).toBeVisible();
				await expect(problems(page)).toHaveCount(0);
			},
		);

		webkitTest(
			`recovers from a stalled request after a reload in the middle of a download, round ${round}`,
			async ({ page }) => {
				answer = stopHalfway;
				await openApp(page);
				await expect.poll(requests).toBe(1);
				await expect(message(page, "Loading sessions")).toBeVisible();

				answer = stall;
				await page.reload();
				await expect.poll(requests).toBe(2);
				await pass(page, 111_000);
				const notice = message(page, FAILED_HEAD);
				await expect(notice).toBeVisible();

				answer = good(sample, { at: berlin("12:05") });
				await press(notice, "Try again");
				await expect(session(page, FIRST_TITLE)).toBeVisible();
				await expect(problems(page)).toHaveCount(0);
			},
		);
	}
});
