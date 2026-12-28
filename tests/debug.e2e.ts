import type { APIRequestContext, Page } from "@playwright/test";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import {
	DEBUG_URL,
	expect,
	fixClock,
	mockSessions,
	NOON,
	openApp,
	test,
} from "./support/app";
import { PREVIEW_URL } from "./support/servers";

const SENTINEL = "debug-sentinel:40c3d3b9";
const FIRST = "Say It Out Loud: Real Stories of Being Left Out and Being Seen!";
const RUNNING = "Welcome to the House of Tea \\o/ <3 (from 11h00 on)";
const BEGINNERS = "Soldering for beginners";

const payload = {
	version: 1,
	days: sample.days,
	tracks: [],
	skipped: [],
	sessions: [
		{
			...sample.sessions[0],
			id: "soldering",
			title: BEGINNERS,
			languages: ["en"],
			start: "2026-12-27T12:00:00+01:00",
			minutes: 60,
		},
	],
};

const button = (page: Page, name: string) =>
	page.getByRole("button", { name, exact: true });

const heading = (page: Page, name: string) =>
	page.getByRole("heading", { name, exact: true });

const notice = (page: Page, text: string) =>
	page.getByRole("status").filter({ hasText: text });

const wide = (page: Page) => Number(page.viewportSize()?.width) >= 1080;

async function expectStale(page: Page, text: string, action: string) {
	await expect(notice(page, text)).toBeVisible();
	await expect(
		notice(page, text).getByRole("button", { name: action }),
	).toBeVisible();
	await expect(heading(page, "On now")).toBeVisible();
	await expect(button(page, RUNNING)).toBeVisible();
}

const cardsOf = (page: Page, titles: string[]) =>
	titles.map((title) => page.getByRole("article").filter({ hasText: title }));

const STATES: Record<string, (page: Page) => Promise<void>> = {
	loading: async (page) => {
		await expect(notice(page, "Loading sessions")).toBeVisible();
		await expect(page.getByRole("article")).toHaveCount(0);
		await expect(button(page, "Try again")).toHaveCount(0);
	},
	failed: async (page) => {
		await expect(heading(page, "Sessions could not be loaded")).toBeVisible();
		await expect(
			notice(
				page,
				"The schedule server did not answer. Try again in a minute.",
			),
		).toBeVisible();
		await expect(button(page, "Try again")).toBeVisible();
		await expect(page.getByRole("article")).toHaveCount(0);
	},
	offline: (page) =>
		expectStale(page, "You are offline. Showing data from 11:40.", "Try again"),
	challenged: (page) =>
		expectStale(
			page,
			"The schedule could not be refreshed. Showing data from 11:40.",
			"Reload",
		),
	partial: async (page) => {
		await expect(
			notice(page, "3 sessions could not be read and are missing."),
		).toBeVisible();
		await expect(heading(page, "On now")).toBeVisible();
		await button(page, "Show which").click();
		const dialog = page.getByRole("dialog", {
			name: "Sessions that could not be read",
		});
		await expect(dialog.getByRole("listitem")).toHaveCount(3);
		await expect(dialog.getByRole("listitem").first()).toHaveText(/.+: .+/);
	},
	"day-over": async (page) => {
		await expect(heading(page, "Day 1 is over")).toBeVisible();
		await expect(
			page.getByText("All of its sessions have finished."),
		).toBeVisible();
		await expect(page.getByRole("article")).toHaveCount(0);
		await button(page, "Show finished sessions").click();
		await expect(button(page, FIRST)).toBeVisible();
	},
	"not-started": async (page) => {
		await expect(page.getByRole("article").first()).toContainText(FIRST);
		await expect(heading(page, "11:30")).toBeVisible();
		await expect(heading(page, "On now")).toHaveCount(0);
		await expect(heading(page, "Finished")).toHaveCount(0);
	},
	midnight: async (page) => {
		const late = cardsOf(page, [
			"Made-up late talk",
			"Made-up talk across midnight",
			"Made-up night show",
			"Made-up last talk of the night",
		]);
		const tops: number[] = [];
		for (const card of late) {
			await expect(card).toHaveCount(1);
			tops.push(
				await card.evaluate((element) => element.getBoundingClientRect().top),
			);
		}
		expect(tops).toEqual(tops.toSorted((a, b) => a - b));
		expect(new Set(tops).size).toBe(late.length);
		await expect(
			page.getByRole("button", { name: "Day 1", pressed: true }),
		).toBeVisible();
		if (!wide(page)) return;
		const grid = page.getByRole("main");
		for (const hour of ["00:00", "01:00"]) {
			await expect(grid.getByText(hour, { exact: true })).toHaveCount(2);
		}
	},
	parallel: async (page) => {
		const titles = [
			"They Can’t Stop the Signal",
			"Made-up overlapping talk",
			"Made-up second overlapping talk",
		];
		const boxes = [];
		for (const card of cardsOf(page, titles)) {
			await expect(card).toHaveCount(1);
			boxes.push(
				await card.evaluate((element) => {
					const { left, right, top, bottom } = element.getBoundingClientRect();
					return { left, right, top, bottom };
				}),
			);
		}
		if (wide(page)) {
			const hall = await page
				.getByRole("region", { name: "access", exact: true })
				.evaluate((element) => {
					const { left, right } = element.getBoundingClientRect();
					return { left, right };
				});
			for (const { left, right } of boxes) {
				expect(left).toBeGreaterThanOrEqual(hall.left - 1);
				expect(right).toBeLessThanOrEqual(hall.right + 1);
			}
		}
		for (const [index, a] of boxes.entries()) {
			for (const b of boxes.slice(index + 1)) {
				const apart = wide(page)
					? a.right <= b.left + 1 || b.right <= a.left + 1
					: a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
				expect(apart, JSON.stringify([a, b])).toBe(true);
			}
		}
	},
	"empty-day": async (page) => {
		await expect(
			page.getByText("The schedule has no sessions on Day 4."),
		).toBeVisible();
		await expect(page.getByRole("article")).toHaveCount(0);
		await button(page, "Go to Day 1 with finished sessions").click();
		await expect(
			page.getByRole("button", { name: "Day 1", pressed: true }),
		).toBeVisible();
		await expect(button(page, FIRST)).toBeVisible();
	},
};

const SCENARIOS = Object.keys(STATES);

const asked = new WeakMap<Page, string[]>();

const apiRequests = (page: Page) => asked.get(page) ?? [];

test.beforeEach(async ({ page }) => {
	const paths: string[] = [];
	asked.set(page, paths);
	page.on("request", (request) => {
		const { pathname } = new URL(request.url());
		if (pathname.startsWith("/api/")) paths.push(pathname);
	});
	await mockSessions(page, payload);
});

const openDebug = (page: Page, address: string) =>
	page.goto(DEBUG_URL + address);

test.describe("debug build", () => {
	test("the gallery lists every scenario", async ({ page }) => {
		await openDebug(page, "/debug");
		await expect(page).toHaveTitle("States");
		await expect(heading(page, "States")).toBeVisible();
		await expect(page.getByRole("link").first()).toBeVisible();
		const addresses = await page
			.getByRole("main")
			.getByRole("link")
			.evaluateAll((links) => links.map((link) => link.getAttribute("href")));
		expect(addresses.toSorted()).toEqual(
			SCENARIOS.map((name) => `/?debug=${name}`).toSorted(),
		);
		await expect(page.getByRole("listitem")).toHaveCount(SCENARIOS.length);
		await expect
			.poll(() =>
				page.evaluate(() =>
					[...document.styleSheets].map(({ href, cssRules }) =>
						href?.endsWith("/gallery.css") ? cssRules.length > 0 : false,
					),
				),
			)
			.toContain(true);
		expect(apiRequests(page)).toEqual([]);
	});

	for (const [name, showsState] of Object.entries(STATES)) {
		test(`the gallery link for "${name}" opens its state`, async ({ page }) => {
			await openDebug(page, "/debug");
			await page.locator(`main a[href="/?debug=${name}"]`).click();
			await expect
				.poll(() => new URL(page.url()).searchParams.get("debug"))
				.toBe(name);
			await showsState(page);
			expect(apiRequests(page)).toEqual([]);
		});
	}

	test("the sample shows the sample sessions", async ({ page }) => {
		await openDebug(page, "/?debug=sample&now=2026-12-27T12:05");
		await expect(heading(page, "On now")).toBeVisible();
		await expect(button(page, RUNNING)).toBeVisible();
		await expect(page.getByText(BEGINNERS)).toHaveCount(0);
		expect(apiRequests(page)).toEqual([]);
	});

	test("the sample opens at 12:05 on Day 1 without now=", async ({ page }) => {
		await page.clock.install({ time: "2026-12-28T05:30:00+01:00" });
		await openDebug(page, "/?debug=sample");
		await expect(heading(page, "On now")).toBeVisible();
		await page.clock.runFor("02:00");
		await expect(heading(page, "On now")).toBeVisible();
		await expect(page.getByText("data from 12:05")).toHaveCount(
			wide(page) ? 1 : 0,
		);
	});

	for (const name of ["failed", "offline"]) {
		test(`"Try again" in "${name}" asks for the sessions`, async ({ page }) => {
			await fixClock(page, NOON);
			await openDebug(page, `/?debug=${name}`);
			await expect(button(page, "Try again")).toBeVisible();
			expect(apiRequests(page)).toEqual([]);
			await button(page, "Try again").click();
			await expect(button(page, BEGINNERS)).toBeVisible();
			expect(apiRequests(page)).toEqual(["/api/sessions"]);
		});
	}

	for (const address of [
		"/?debug=sample&now=2026-12-28T05:30",
		"/?debug=not-started&now=2026-12-28T05:30",
		"/?debug=sample&now=2026-12-28T04:30:00Z",
	]) {
		test(`now= sets and stops the clock: ${address}`, async ({ page }) => {
			await page.clock.install({ time: NOON });
			await openDebug(page, address);
			await expect(heading(page, "Day 1 is over")).toBeVisible();
			await page.clock.runFor("02:00");
			await expect(heading(page, "Day 1 is over")).toBeVisible();
			await expect(heading(page, "On now")).toHaveCount(0);
			expect(apiRequests(page)).toEqual([]);
		});
	}

	for (const [theme, system] of [
		["dark", "light"],
		["light", "dark"],
	] as const) {
		test(`theme=${theme} overrides a ${system} system`, async ({ page }) => {
			await page.emulateMedia({ colorScheme: system });
			await openDebug(page, "/?debug=offline");
			await expect(page.locator("html")).toHaveAttribute("data-theme", system);
			await openDebug(page, `/?debug=offline&theme=${theme}`);
			await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
		});
	}
});

test.describe("service worker", () => {
	test.use({ serviceWorkers: "allow" });

	const workers = (page: Page) =>
		page.evaluate(async () => {
			const all = await navigator.serviceWorker.getRegistrations();
			return all.length;
		});

	test("only the production build registers one", async ({ page, request }) => {
		await openApp(page);
		await expect.poll(() => workers(page)).toBe(1);
		expect((await request.get(`${PREVIEW_URL}/sw.js`)).status()).toBe(200);

		await openDebug(page, "/?debug=offline");
		await expect(button(page, "Try again")).toBeVisible();
		expect(await workers(page)).toBe(0);
		expect((await request.get(`${DEBUG_URL}/sw.js`)).status()).toBe(404);
	});
});

async function expectOrdinaryApp(page: Page) {
	await expect(page).toHaveTitle("40C3 Sessions");
	await expect(button(page, BEGINNERS)).toBeVisible();
	await expect(heading(page, "On now")).toBeVisible();
	await expect(page.getByRole("article")).toHaveCount(1);
	await expect(notice(page, "Showing data from")).toHaveCount(0);
	await expect(notice(page, "could not be read")).toHaveCount(0);
	expect(apiRequests(page)).toEqual(["/api/sessions"]);
}

async function collect(
	page: Page,
	request: APIRequestContext,
	origin: string,
): Promise<Map<string, string>> {
	const paths = new Set(["/", "/index.html"]);
	page.on("response", (response) => {
		const url = new URL(response.url());
		if (url.origin === origin && !url.pathname.startsWith("/api/")) {
			paths.add(url.pathname);
		}
	});
	await page.goto(`${origin}/?debug=sample&now=2026-12-27T12:05`, {
		waitUntil: "networkidle",
	});
	await page.goto(`${origin}/debug`, { waitUntil: "networkidle" });
	const worker = await request.get(`${origin}/sw.js`);
	if (worker.ok()) {
		paths.add("/sw.js");
		for (const [, path = ""] of (await worker.text()).matchAll(
			/"(\/[^"]+)":"sha256-/g,
		)) {
			paths.add(path);
		}
	}
	const files = new Map<string, string>();
	for (const path of paths) {
		if (/\.(?:woff2|png|ico)$/.test(path)) continue;
		const response = await page.evaluate(async (address) => {
			const answer = await fetch(address);
			return { status: answer.status, text: await answer.text() };
		}, origin + path);
		expect(response.status, path).toBe(200);
		files.set(path, response.text);
	}
	return files;
}

const ascii = (text: string) => /^[ -~]+$/.test(text) && !/["\\]/.test(text);

const DEBUG_TEXTS = [
	SENTINEL,
	"gallery",
	"day-over",
	"not-started",
	"empty-day",
	"Made-up",
	"made-up",
	"Example Speaker",
	"These are the states of the app that have no design.",
	...sample.sessions.map(({ title }) => title).filter(ascii),
];

const found = (files: Map<string, string>) =>
	DEBUG_TEXTS.filter((text) =>
		[...files.values()].some((content) => content.includes(text)),
	);

test.describe("production build", () => {
	test.beforeEach(async ({ page }) => {
		await fixClock(page, NOON);
	});

	for (const address of [
		"/debug",
		...["sample", ...SCENARIOS].map((name) => `/?debug=${name}`),
	]) {
		test(`${address} shows the ordinary app`, async ({ page }) => {
			const { promise: held, resolve: answer } = Promise.withResolvers<void>();
			await page.route("**/api/sessions", async (route) => {
				await held;
				await route.fallback();
			});
			await openApp(page, address.slice(1));
			await expect(notice(page, "Loading sessions")).toBeVisible();
			await expect(page.getByRole("article")).toHaveCount(0);
			answer();
			await expectOrdinaryApp(page);
			await expect(heading(page, "States")).toHaveCount(0);
		});
	}

	test("now= and theme= change nothing", async ({ page }) => {
		for (const [system, theme] of [
			["light", "dark"],
			["dark", "light"],
		] as const) {
			await page.emulateMedia({ colorScheme: system });
			apiRequests(page).length = 0;
			await openApp(page, `?now=2026-12-28T05:30&theme=${theme}`);
			await expectOrdinaryApp(page);
			await expect(page.locator("html")).toHaveAttribute("data-theme", system);
		}
	});

	test("the gallery's styles are only in the debug build", async ({
		request,
	}) => {
		const debug = await request.get(`${DEBUG_URL}/gallery.css`);
		expect(debug.status()).toBe(200);
		expect(await debug.text()).toContain(".gallery");
		const production = await request.get(`${PREVIEW_URL}/gallery.css`);
		expect(production.status()).toBe(404);
	});

	test("no served file contains debug code or sample sessions", async ({
		page,
		request,
	}) => {
		const files = await collect(page, request, PREVIEW_URL);
		const names = [...files.keys()];
		expect(names).toContain("/sw.js");
		expect(names.filter((name) => name.endsWith(".js")).length).toBeGreaterThan(
			1,
		);
		expect(
			names.filter((name) => name.endsWith(".css")).length,
		).toBeGreaterThan(0);
		expect(found(files)).toEqual([]);
	});

	test("the search for debug code finds all of it in the debug build", async ({
		page,
		request,
	}) => {
		expect(found(await collect(page, request, DEBUG_URL))).toEqual(DEBUG_TEXTS);
	});
});
