import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Page, webkit } from "@playwright/test";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import { expect, fixClock, NOON, test as base } from "./support/app";
import { PREVIEW_URL } from "./support/servers";

const SHELL = "sessions-shell-";
const DATA = "sessions-data-v1";

const session = (title: string, start: string, day: number) => ({
	id: title.toLowerCase().replaceAll(" ", "-"),
	title,
	start: `${start}:00+01:00`,
	minutes: 60,
	day,
	room: "Workshop Room",
	type: "sos",
	languages: ["en"],
	speakers: [],
	track: "",
	trackSlug: "",
	recorded: null,
	interpretations: [],
	format: "Workshop",
	url: "https://example.org/",
});

const SOLDERING = "Soldering for beginners";
const CHOIR = "Chaos choir rehearsal";
const BREAKFAST = "Quiet breakfast";
const LATE_ADDITION = "Late addition";

const payload = (...more: ReturnType<typeof session>[]) => ({
	version: 1,
	days: sample.days,
	tracks: [],
	skipped: [],
	sessions: [
		session(SOLDERING, "2026-12-27T12:00", 1),
		...more,
		session(BREAKFAST, "2026-12-28T10:00", 2),
		session(CHOIR, "2026-12-28T12:00", 2),
	],
});

interface Reply {
	status: number;
	headers: Record<string, string>;
	body: Buffer | string;
}

const html = (body: string, status = 200): Reply => ({
	status,
	headers: { "content-type": "text/html" },
	body,
});

const FIREWALL_PAGE =
	"<!doctype html><html lang=en><title>Checkpoint</title><h1>Checking your browser</h1>";

interface Site {
	url: string;
	online: boolean;
	log: string[];
	files: Map<string, Reply>;
	visits: { reply?: Reply; after?: number };
	sessions: { payload: unknown; etag: string; at: string };
	held: number;
}

const isVisit = (path: string) =>
	!path.includes(".") && !path.startsWith("/api/");

const fetched = new Map<string, Promise<Reply>>();

function built(path: string): Promise<Reply> {
	const known = fetched.get(path);
	if (known) return known;
	const reply = fetch(PREVIEW_URL + path).then(async (response) => ({
		status: response.status,
		headers: {
			"content-type": response.headers.get("content-type") ?? "",
			"content-security-policy":
				response.headers.get("content-security-policy") ?? "",
			// Without this the browser's own cache could stand in for the worker's store.
			"cache-control": "no-store",
		},
		body: Buffer.from(await response.arrayBuffer()),
	}));
	fetched.set(path, reply);
	return reply;
}

const text = async (path: string) => String((await built(path)).body);

const test = base.extend<{ site: Site }>({
	// biome-ignore lint/correctness/noEmptyPattern: Playwright reads the needed fixtures from this pattern and accepts nothing else here
	site: async ({}, use) => {
		const site: Site = {
			url: "",
			online: true,
			log: [],
			files: new Map(),
			visits: {},
			sessions: { payload: payload(), etag: '"first"', at: NOON },
			held: 0,
		};
		const server = createServer(async (request, response) => {
			if (!site.online) {
				request.socket.destroy();
				return;
			}
			const path = new URL(request.url ?? "/", site.url).pathname;
			site.log.push(path);
			if (path === "/api/sessions") {
				const at = new Date(site.sessions.at);
				response.writeHead(200, {
					"content-type": "application/json",
					etag: site.sessions.etag,
					date: at.toUTCString(),
					"x-generated-at": at.toISOString(),
				});
				response.end(JSON.stringify(site.sessions.payload));
				return;
			}
			let reply = site.files.get(path);
			if (isVisit(path)) {
				const { after = 0 } = site.visits;
				if (after > 0) site.held += 1;
				if (after === Number.POSITIVE_INFINITY) return;
				await new Promise((resolve) => setTimeout(resolve, after));
				reply = site.visits.reply ?? site.files.get("/index.html");
			}
			const { status, headers, body } = reply ?? (await built(path));
			response.writeHead(status, headers);
			response.end(body);
		});
		await new Promise<void>((resolve) =>
			server.listen(0, "127.0.0.1", resolve),
		);
		site.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		await use(site);
		server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve));
	},
});

// In an ordinary context WebKit loses Cache Storage on reload.
const webkitTest = test.extend({
	// biome-ignore lint/correctness/noEmptyPattern: Playwright reads the needed fixtures from this pattern and accepts nothing else here
	context: async ({}, use) => {
		const folder = await mkdtemp(join(tmpdir(), "sessions-offline-"));
		try {
			const context = await webkit.launchPersistentContext(folder);
			await use(context);
			await context.close();
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	},
});

const button = (page: Page, title: string) =>
	page.getByRole("button", { name: title, exact: true });

const stores = (page: Page) => page.evaluate(() => caches.keys());

const shells = async (page: Page) =>
	(await stores(page)).filter((name) => name.startsWith(SHELL));

const storedPaths = (page: Page, store: string) =>
	page.evaluate(async (name) => {
		const requests = await (await caches.open(name)).keys();
		return requests.map(({ url }) => new URL(url).pathname).sort();
	}, store);

const storedText = (page: Page, store: string, path: string) =>
	page.evaluate(
		async ([name = "", key = ""]) =>
			(await (await caches.open(name)).match(key))?.text(),
		[store, path],
	);

const workerState = (page: Page) =>
	page.evaluate(async () => {
		const registration = await navigator.serviceWorker.getRegistration();
		return navigator.serviceWorker.controller === null
			? undefined
			: registration?.active?.state;
	});

async function visit(page: Page, site: Site): Promise<string> {
	await page.goto(site.url);
	await expect(button(page, SOLDERING)).toBeVisible();
	await expect.poll(() => workerState(page)).toBe("activated");
	await expect
		.poll(() => storedPaths(page, DATA))
		.toContain("/api/sessions/confirmed-at");
	await expect.poll(() => shells(page)).toHaveLength(1);
	return (await shells(page))[0] ?? "";
}

async function disconnect(page: Page, site: Site): Promise<void> {
	site.online = false;
	await page.context().setOffline(true);
}

async function reconnect(page: Page, site: Site): Promise<void> {
	site.online = true;
	await page.context().setOffline(false);
}

const loadedFonts = (page: Page) =>
	page.evaluate(async () => {
		await document.fonts.ready;
		return [...document.fonts]
			.filter(({ status }) => status === "loaded")
			.map(({ family }) => family.replaceAll('"', ""))
			.sort();
	});

const NEXT_TITLE = "40C3 Sessions, next release";
const NEXT_SCRIPT = "/assets/next-release.js";

const integrity = (content: string) =>
	`sha256-${createHash("sha256").update(content).digest("base64")}`;

async function release(site: Site, shell: string): Promise<void> {
	const page = await text("/index.html");
	const script = /src="(\/assets\/[^"]+\.js)"/.exec(page)?.[1] ?? "";
	const nextPage = page
		.replace("<title>40C3 Sessions<", `<title>${NEXT_TITLE}<`)
		.replaceAll(script, NEXT_SCRIPT);
	const worker = await text("/sw.js");
	const version = shell.slice(SHELL.length);
	for (const part of [script, integrity(page), version]) {
		expect(part).not.toBe("");
		expect(worker).toContain(part);
	}
	const nextWorker = worker
		.replaceAll(script, NEXT_SCRIPT)
		.replaceAll(integrity(page), integrity(nextPage))
		.replaceAll(version, "next");
	const [pageFile, scriptFile, workerFile] = await Promise.all(
		["/index.html", script, "/sw.js"].map(built),
	);
	if (!pageFile || !scriptFile || !workerFile) throw new Error("No build");
	site.files.set("/index.html", { ...pageFile, body: nextPage });
	site.files.set(NEXT_SCRIPT, scriptFile);
	site.files.set(script, html("", 404));
	site.files.set("/sw.js", { ...workerFile, body: nextWorker });
}

const updateWorker = (page: Page) =>
	page.evaluate(async () => {
		const registration = await navigator.serviceWorker.ready;
		const end = new Promise<string>((resolve) => {
			registration.addEventListener("updatefound", () => {
				const worker = registration.installing;
				worker?.addEventListener("statechange", () => {
					if (["activated", "redundant"].includes(worker.state)) {
						resolve(worker.state);
					}
				});
			});
		});
		await registration.update();
		return end;
	});

for (const [engine, engineTest] of [
	["Chromium", test],
	["WebKit", webkitTest],
] as const) {
	engineTest.describe(engine, () => {
		engineTest.use({
			serviceWorkers: "allow",
			allowedErrors: /status of (?:429|500)|\/api\/sessions\)$/,
		});

		engineTest.skip(
			({ viewport }) => engine === "WebKit" && Number(viewport?.width) > 500,
			"The worker does not depend on the layout, so WebKit runs once, as a phone",
		);

		engineTest.beforeEach(async ({ page }) => {
			await fixClock(page, NOON);
		});

		if (engine === "WebKit") {
			engineTest(
				"runs at the size of the phone",
				async ({ page, viewport, deviceScaleFactor, hasTouch }) => {
					const drawn = await page.evaluate(() => ({
						viewport: { width: innerWidth, height: innerHeight },
						deviceScaleFactor: devicePixelRatio,
						hasTouch: "ontouchstart" in window,
					}));
					expect(drawn).toEqual({ viewport, deviceScaleFactor, hasTouch });
				},
			);
		}

		engineTest(
			"one visit stores the page, every file it loads and the sessions",
			async ({ page, site }) => {
				const shell = await visit(page, site);
				const files = await storedPaths(page, shell);
				const loaded = site.log.filter((path) => path.startsWith("/assets/"));
				expect(loaded.length).toBeGreaterThan(2);
				expect(files).toEqual(
					expect.arrayContaining(["/index.html", ...loaded]),
				);
				expect(files.filter((path) => path.startsWith("/api/"))).toEqual([]);
			},
		);

		engineTest(
			"a reload without a connection shows the app, its fonts and the stored sessions",
			async ({ page, site }) => {
				await visit(page, site);
				const fonts = await loadedFonts(page);
				expect(fonts).toEqual(
					expect.arrayContaining(["Atkinson Next", "Jersey 10"]),
				);

				await disconnect(page, site);
				const requests = site.log.length;
				await page.reload();
				await expect(button(page, SOLDERING)).toBeVisible();
				await expect(
					page.getByRole("status").filter({
						hasText: "You are offline. Showing data from 12:05.",
					}),
				).toBeVisible();
				await expect.poll(() => loadedFonts(page)).toEqual(fonts);
				expect(site.log).toHaveLength(requests);

				site.sessions = {
					payload: payload(session(LATE_ADDITION, "2026-12-27T12:30", 1)),
					etag: '"second"',
					at: "2026-12-27T12:06:00+01:00",
				};
				await reconnect(page, site);
				await expect(button(page, LATE_ADDITION)).toBeVisible();
				await expect(page.getByText("You are offline")).toHaveCount(0);
			},
		);

		engineTest(
			"a deep address opens without a connection",
			async ({ page, site }) => {
				await visit(page, site);
				await disconnect(page, site);
				await page.goto(`${site.url}/?view=table&day=2&q=chaos`);
				await expect(page.getByRole("searchbox")).toHaveValue("chaos");
				await expect(
					page.getByRole("button", { name: "Day 2", pressed: true }),
				).toBeVisible();
				await expect(
					page.getByRole("main").getByText(CHOIR, { exact: true }),
				).toBeVisible();
				await expect(
					page.getByRole("main").getByText(BREAKFAST, { exact: true }),
				).toHaveCount(0);
				await expect(page.getByText("You are offline")).toBeVisible();
			},
		);

		engineTest(
			"the worker never answers for the sessions",
			async ({ page, site }) => {
				await visit(page, site);
				const ask = () =>
					page.evaluate(() =>
						fetch("/api/sessions").then(
							(response) => response.headers.get("etag"),
							() => "no answer",
						),
					);
				for (const etag of ['"second"', '"third"']) {
					site.sessions.etag = etag;
					expect(await ask()).toBe(etag);
				}
				await disconnect(page, site);
				expect(await ask()).toBe("no answer");
				await expect(page.goto(`${site.url}/api/sessions`)).rejects.toThrow();
			},
		);

		for (const status of [429, 500]) {
			engineTest(
				`a visit answered with ${status} shows that answer and does not store it`,
				async ({ page, site }) => {
					const shell = await visit(page, site);
					const files = await storedPaths(page, shell);
					site.visits.reply = html(FIREWALL_PAGE, status);
					const response = await page.reload();
					expect(response?.status()).toBe(status);
					await expect(
						page.getByRole("heading", { name: "Checking your browser" }),
					).toBeVisible();
					expect(await shells(page)).toEqual([shell]);
					expect(await storedPaths(page, shell)).toEqual(files);
					expect(await storedText(page, shell, "/index.html")).toBe(
						await text("/index.html"),
					);

					await disconnect(page, site);
					await page.reload();
					await expect(button(page, SOLDERING)).toBeVisible();
				},
			);
		}

		engineTest(
			"a first visit with a file that does not match its hash stores no page",
			async ({ page, site }) => {
				site.files.set("/index.html", html(FIREWALL_PAGE));
				site.visits.reply = await built("/index.html");
				await page.goto(site.url);
				await expect(button(page, SOLDERING)).toBeVisible();
				await expect.poll(() => site.log).toContain("/index.html");
				await expect
					.poll(() =>
						page.evaluate(async () => {
							const all = await navigator.serviceWorker.getRegistrations();
							return all.length;
						}),
					)
					.toBe(0);
				for (const shell of await shells(page)) {
					expect(await storedPaths(page, shell)).toEqual([]);
				}

				site.files.clear();
				await visit(page, site);
			},
		);

		for (const [problem, path, reply] of [
			["a page of another release", "/index.html", html(FIREWALL_PAGE)],
			["a refused script", NEXT_SCRIPT, html(FIREWALL_PAGE, 429)],
		] as const) {
			engineTest(
				`a new release with ${problem} is not installed`,
				async ({ page, site }) => {
					const shell = await visit(page, site);
					const files = await storedPaths(page, shell);
					await release(site, shell);
					site.files.set(path, reply);
					expect(await updateWorker(page)).toBe("redundant");
					expect(await workerState(page)).toBe("activated");
					expect(await storedPaths(page, shell)).toEqual(files);
					expect(await storedText(page, shell, "/index.html")).toBe(
						await text("/index.html"),
					);
					for (const name of await shells(page)) {
						if (name === shell) continue;
						expect(await storedPaths(page, name)).toEqual([]);
					}

					await disconnect(page, site);
					await page.reload();
					await expect(page).toHaveTitle("40C3 Sessions");
					await expect(button(page, SOLDERING)).toBeVisible();
				},
			);
		}

		engineTest(
			"a new release shows on the next visit and replaces the stored page",
			async ({ page, site }) => {
				const shell = await visit(page, site);
				await release(site, shell);
				await page.reload();
				await expect(page).toHaveTitle(NEXT_TITLE);
				await expect(button(page, SOLDERING)).toBeVisible();
				await expect
					.poll(async () => (await stores(page)).sort())
					.toEqual([DATA, `${SHELL}next`]);
				expect(await storedPaths(page, `${SHELL}next`)).toContain(NEXT_SCRIPT);

				await disconnect(page, site);
				await page.reload();
				await expect(page).toHaveTitle(NEXT_TITLE);
				await expect(button(page, SOLDERING)).toBeVisible();
				await expect(page.getByText("You are offline")).toBeVisible();
			},
		);

		engineTest(
			"a slow answer is still preferred to the stored page",
			async ({ page, site }) => {
				const shell = await visit(page, site);
				await release(site, shell);
				site.visits.after = 2_000;
				await page.reload();
				await expect(page).toHaveTitle(NEXT_TITLE);
				await expect(button(page, SOLDERING)).toBeVisible();
				expect(site.held).toBeGreaterThan(0);
			},
		);

		engineTest(
			"a reload on a connection that hangs shows the stored page after about 4 seconds",
			async ({ page, site }) => {
				const shell = await visit(page, site);
				site.visits.after = Number.POSITIVE_INFINITY;
				const start = performance.now();
				await page.reload({ timeout: 15_000 });
				expect(performance.now() - start).toBeGreaterThan(3_500);
				await expect(page).toHaveTitle("40C3 Sessions");
				await expect(button(page, SOLDERING)).toBeVisible();
				expect(site.held).toBeGreaterThan(0);

				await release(site, shell);
				site.visits = {};
				await page.reload();
				await expect(page).toHaveTitle(NEXT_TITLE);
				await expect
					.poll(async () => (await stores(page)).sort())
					.toEqual([DATA, `${SHELL}next`]);
			},
		);

		for (const [missing, isMissing] of [
			["any stored file", () => true],
			["a stored script", (path: string) => path.endsWith(".js")],
		] as const) {
			engineTest(
				`without ${missing} a connection that hangs keeps waiting`,
				async ({ page, site }) => {
					const shell = await visit(page, site);
					const lost = (await storedPaths(page, shell)).filter(isMissing);
					expect(lost).not.toEqual([]);
					await page.evaluate(
						async ([name, paths]) => {
							const store = await caches.open(name);
							await Promise.all(paths.map((path) => store.delete(path)));
						},
						[shell, lost] as const,
					);
					const answer = await built("/index.html");
					site.visits = {
						after: 7_000,
						reply: {
							...answer,
							body: String(answer.body).replace(
								"40C3 Sessions<",
								`${NEXT_TITLE}<`,
							),
						},
					};
					await page.reload();
					await expect(page).toHaveTitle(NEXT_TITLE);
					await expect(button(page, SOLDERING)).toBeVisible();
					expect(site.held).toBeGreaterThan(0);
				},
			);
		}
	});
}
