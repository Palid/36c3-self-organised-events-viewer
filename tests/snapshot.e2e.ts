import {
	createServer,
	request as forward,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import { DEBUG_URL, expect, NOON, openApp, test as base } from "./support/app";
import { PREVIEW_PORT, PREVIEW_URL } from "./support/servers";

interface Exchange {
	request: IncomingMessage;
	response: ServerResponse;
}
type Answer = (exchange: Exchange) => void;

const FIRST_TITLE = "Textile Hacking: An introduction";
const NEW_TITLE = "Textile Hacking: moved to the big room";
const FAILED_HEAD = "Sessions could not be loaded";
const STALE = "The schedule could not be refreshed. Showing data from 11:40.";
const SNAPSHOT_PATH = "/sessions-snapshot.json";

// A server between the browser and the preview, so that requests are seen and answered in the same way with a service worker.
let sessions: Answer;
let snapshot: Answer | null;
let asked: { sessions: Exchange[]; snapshot: Exchange[] };
let port = 0;

const server = createServer((request, response) => {
	response.sendDate = false;
	const exchange = { request, response };
	if (request.url === "/api/sessions") {
		asked.sessions.push(exchange);
		sessions(exchange);
		return;
	}
	if (request.url === SNAPSHOT_PATH) {
		asked.snapshot.push(exchange);
		if (snapshot !== null) {
			snapshot(exchange);
			return;
		}
	}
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

test.use({ allowedErrors: /^Failed to load resource: .*\/api\/sessions\)$/ });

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
	sessions = stall;
	snapshot = null;
	asked = { sessions: [], snapshot: [] };
	await page.clock.install({ time: NOON });
});

const stall: Answer = () => {};
const status =
	(code: number): Answer =>
	({ response }) => {
		response.writeHead(code).end();
	};

const withTitle = (title: string) => ({
	...sample,
	sessions: sample.sessions.map((session) =>
		session.title === FIRST_TITLE ? { ...session, title } : session,
	),
});

const good =
	(payload: unknown, etag: string, time: string): Answer =>
	({ response }) => {
		response
			.writeHead(200, {
				"Content-Type": "application/json; charset=utf-8",
				"Cache-Control": "public, max-age=0, must-revalidate",
				ETag: etag,
				"X-Generated-At": new Date(`2026-12-27T${time}:00+01:00`).toISOString(),
			})
			.end(JSON.stringify(payload));
	};

const file =
	(content: unknown): Answer =>
	({ response }) => {
		response
			.writeHead(200, {
				"Content-Type": "application/json",
				"Cache-Control": "public, max-age=0, must-revalidate",
			})
			.end(typeof content === "string" ? content : JSON.stringify(content));
	};

const SNAPSHOT = {
	generatedAt: "2026-12-27T10:40:00.000Z",
	etag: '"snapshot"',
	feedVersion: "1.0",
	payload: sample,
};

const session = (page: Page, title: string): Locator =>
	page.getByRole("button", { name: title, exact: true });
const message = (page: Page, text: string): Locator =>
	page.getByRole("status").filter({ hasText: text });
const problems = (page: Page): Locator =>
	page
		.getByRole("status")
		.filter({ hasText: /could not be|You are offline|has to be reloaded/ });

// Requests the page sent earlier have reached the server once this one is answered.
async function roundTrip(page: Page): Promise<void> {
	await page.evaluate(() => fetch("/manifest.webmanifest").then(() => null));
}

const storedTag = (page: Page) =>
	page.evaluate(async () => {
		const cache = await caches.open("sessions-data-v1");
		return (await cache.match("/api/sessions"))?.headers.get("etag");
	});

async function openAndWait(page: Page, seconds = 6): Promise<void> {
	await openApp(page);
	await expect.poll(() => asked.sessions.length).toBe(1);
	await page.clock.fastForward(seconds * 1000);
}

test("a function that hangs: the snapshot appears after the wait and says how old it is", async ({
	page,
}) => {
	snapshot = file(SNAPSHOT);
	await openApp(page);
	await expect.poll(() => asked.sessions.length).toBe(1);
	await expect(message(page, "Loading sessions")).toBeVisible();
	await page.clock.fastForward(6000);
	await expect(session(page, FIRST_TITLE)).toBeVisible();
	await expect(message(page, STALE)).toBeVisible();
	await expect(message(page, "Loading sessions")).toHaveCount(0);
	expect(asked.sessions[0]?.response.destroyed).toBe(false);
	expect(asked.snapshot).toHaveLength(1);
});

test("the function's late answer replaces the snapshot", async ({ page }) => {
	snapshot = file(SNAPSHOT);
	await openAndWait(page);
	await expect(message(page, STALE)).toBeVisible();

	for (const exchange of asked.sessions)
		good(withTitle(NEW_TITLE), '"new"', "12:05")(exchange);
	await expect(session(page, NEW_TITLE)).toBeVisible();
	await expect(session(page, FIRST_TITLE)).toHaveCount(0);
	await expect(problems(page)).toHaveCount(0);
	await expect.poll(() => storedTag(page)).toBe('"new"');
	expect(asked.sessions).toHaveLength(1);
});

test("an answer that arrives while the snapshot loads drops the snapshot", async ({
	page,
}) => {
	snapshot = stall;
	await openAndWait(page);
	await expect.poll(() => asked.snapshot.length).toBe(1);
	for (const exchange of asked.sessions)
		good(withTitle(NEW_TITLE), '"new"', "12:05")(exchange);
	await expect(session(page, NEW_TITLE)).toBeVisible();
	await expect.poll(() => asked.snapshot[0]?.response.destroyed).toBe(true);
	await expect(problems(page)).toHaveCount(0);
});

test("a function that answers 502: the snapshot appears at once, is kept, and is refreshed", async ({
	page,
}) => {
	sessions = status(502);
	snapshot = file(SNAPSHOT);
	await openApp(page);
	await expect(session(page, FIRST_TITLE)).toBeVisible();
	await expect(message(page, STALE)).toBeVisible();
	await expect.poll(() => storedTag(page)).toBe('"snapshot"');

	await page.reload();
	await expect(message(page, STALE)).toBeVisible();
	await expect(session(page, FIRST_TITLE)).toBeVisible();
	expect(asked.snapshot).toHaveLength(1);
	expect(asked.sessions[1]?.request.headers["if-none-match"]).toBe(
		'"snapshot"',
	);

	sessions = good(withTitle(NEW_TITLE), '"new"', "12:05");
	await message(page, STALE).getByRole("button", { name: "Try again" }).click();
	await expect(session(page, NEW_TITLE)).toBeVisible();
	await expect(problems(page)).toHaveCount(0);
});

for (const [what, content] of [
	["no snapshot", null],
	["a snapshot that is cut off", JSON.stringify(SNAPSHOT).slice(0, 5000)],
	[
		"a snapshot of an older format",
		{ ...SNAPSHOT, payload: { ...sample, version: 0 } },
	],
] as const) {
	test(`${what}: the failure is shown, and "Try again" loads the sessions`, async ({
		page,
	}) => {
		sessions = status(502);
		if (content !== null) snapshot = file(content);
		await openApp(page);
		const notice = message(page, FAILED_HEAD);
		await expect(notice).toContainText(
			"The schedule server did not answer. Try again in a minute.",
		);
		expect(asked.snapshot).toHaveLength(1);
		expect(asked.snapshot[0]?.response.statusCode).toBe(
			content === null ? 404 : 200,
		);

		sessions = good(sample, '"new"', "12:05");
		await notice.getByRole("button", { name: "Try again" }).click();
		await expect(session(page, FIRST_TITLE)).toBeVisible();
		await expect(problems(page)).toHaveCount(0);
	});
}

test("a quick answer: the snapshot is never requested", async ({ page }) => {
	snapshot = file(SNAPSHOT);
	sessions = good(withTitle(NEW_TITLE), '"new"', "12:05");
	await openApp(page);
	await expect(session(page, NEW_TITLE)).toBeVisible();
	await page.clock.fastForward(60_000);
	await roundTrip(page);
	expect(asked.snapshot).toHaveLength(0);
});

test("a stored copy: the snapshot is never requested", async ({ page }) => {
	sessions = good(withTitle(NEW_TITLE), '"new"', "12:05");
	await openApp(page);
	await expect(session(page, NEW_TITLE)).toBeVisible();
	await expect.poll(() => storedTag(page)).toBe('"new"');

	snapshot = file(SNAPSHOT);
	sessions = stall;
	await page.reload();
	await expect(session(page, NEW_TITLE)).toBeVisible();
	await expect.poll(() => asked.sessions.length).toBe(2);
	await page.clock.fastForward(111_000);
	await expect(
		message(
			page,
			"The schedule could not be refreshed. Showing data from 12:05.",
		),
	).toBeVisible();
	await roundTrip(page);
	expect(asked.snapshot).toHaveLength(0);
});

test("both builds are served without a snapshot", async ({ request }) => {
	for (const url of [PREVIEW_URL, DEBUG_URL]) {
		const answer = await request.get(url + SNAPSHOT_PATH);
		expect(answer.status()).toBe(404);
		expect(answer.headers()["cache-control"]).toBe(
			"public, max-age=0, must-revalidate",
		);
	}
});

test.describe("with the service worker", () => {
	test.use({ serviceWorkers: "allow" });

	test("the worker neither stores nor answers the snapshot", async ({
		page,
	}) => {
		sessions = status(502);
		snapshot = file(SNAPSHOT);
		await openApp(page);
		await expect(message(page, STALE)).toBeVisible();
		await expect
			.poll(() =>
				page.evaluate(() => navigator.serviceWorker.controller?.state),
			)
			.toBe("activated");

		const before = asked.snapshot.length;
		const statuses = await page.evaluate(async (path) => {
			const first = await fetch(path);
			return [first.status, (await caches.match(path)) === undefined];
		}, SNAPSHOT_PATH);
		expect(statuses).toEqual([200, true]);
		expect(asked.snapshot).toHaveLength(before + 1);

		snapshot = ({ response }) => response.destroy();
		await expect(page.goto(SNAPSHOT_PATH)).rejects.toThrow();
	});
});

for (const theme of ["light", "dark"] as const) {
	test(`the snapshot state has no accessibility violations: ${theme}`, async ({
		page,
	}) => {
		await page.emulateMedia({ colorScheme: theme });
		snapshot = file(SNAPSHOT);
		await openAndWait(page);
		await expect(message(page, STALE)).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
		const { violations } = await new AxeBuilder({ page })
			.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
			.analyze();
		expect(violations).toEqual([]);
	});
}
