import type { Locator, Page, Route } from "@playwright/test";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import {
	DEBUG_URL,
	expect,
	fixClock,
	mockSessions,
	NOON,
	test,
} from "./support/app";

const SETTINGS_KEY = "sessions-settings";
const HOSTILE = "<img src=x onerror=window.__pwned=1>";

const byId = (id: string) => {
	const found = sample.sessions.find((session) => session.id === id);
	if (found === undefined) throw new Error(`Not in the sample: ${id}`);
	return found;
};
const railway = byId(
	"40c3-3252-securing-future-railway-radio-what-we-can-learn-from-gsm-r",
);
const celestial = byId("40c3-2819-celestial-navigation-with-lots-of-math");
const laterInRoom = sample.sessions.find(
	(session) => session.room === railway.room && session.start > railway.start,
);
const dayTwo = {
	...celestial,
	id: "day-two-talk",
	title: "A talk on the second day",
	start: "2026-12-28T14:00:00+01:00",
	day: 2,
};
const payload = { ...sample, sessions: [...sample.sessions, dayTwo] };
const withoutCelestial = {
	...payload,
	sessions: payload.sessions.filter((session) => session.id !== celestial.id),
};

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1080;

async function serve(page: Page): Promise<void> {
	await fixClock(page, NOON);
	await mockSessions(page, payload);
}

const params = (page: Page) =>
	Object.fromEntries(new URL(page.url()).searchParams);

async function expectAddress(
	page: Page,
	expected: Record<string, string>,
): Promise<void> {
	await expect.poll(() => params(page)).toEqual(expected);
}

const entryLayer = (page: Page) =>
	page.evaluate(() => history.state?.sessions ?? null);
const entries = (page: Page) => page.evaluate(() => history.length);

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The table names its buttons "Details: <title>"; the other views use the title.
const row = (page: Page, title: string) =>
	page.getByRole("button", {
		name: new RegExp(`^(Details: )?${escaped(title)}$`),
	});

const details = (page: Page) => page.getByLabel("Session details");
const detailsTitle = (page: Page, title: string) =>
	details(page).getByRole("heading", { level: 2, name: title, exact: true });

const closeDetails = (page: Page) =>
	details(page)
		.getByRole("button", { name: /^(Close details|All sessions)$/ })
		.click();

const dayButton = (page: Page, day: number) =>
	page
		.getByRole("group", { name: "Day" })
		.getByRole("button", { name: new RegExp(`^Day ${day}\\b`) });

const searchBox = (page: Page) =>
	page.getByRole("searchbox", { name: /^Search sessions/ });

const savedToggle = (page: Page, count: number) =>
	page.getByRole("button", {
		name: new RegExp(`^(Saved|Show saved only) ${count}$`),
	});

const star = (page: Page, title: string) =>
	page.getByRole("button", {
		name: new RegExp(`^(Save|Remove from saved): ${escaped(title)}$`),
	});

const filtersDialog = (page: Page) =>
	page.getByRole("dialog", { name: "Filters", exact: true });
const fieldsDialog = (page: Page) =>
	page.getByRole("dialog", { name: "Fields", exact: true });
const skippedDialog = (page: Page) =>
	page.getByRole("dialog", { name: "Sessions that could not be read" });

const filterControls = (page: Page) =>
	isPhone(page)
		? filtersDialog(page)
		: page.getByRole("complementary", { name: "Day and filters" });

async function openFilters(page: Page): Promise<void> {
	await page.getByRole("button", { name: "Filters", exact: true }).click();
	await expect(filtersDialog(page)).toBeVisible();
}

const VIEW_NAMES = {
	list: { desktop: /^List$/, phone: /^List/ },
	table: { desktop: /^Table$/, phone: /^Condensed/ },
	plan: { desktop: /^Fahrplan$/, phone: /^Fahrplan/ },
};

async function viewChoice(
	page: Page,
	view: keyof typeof VIEW_NAMES,
): Promise<Locator> {
	if (!isPhone(page)) {
		return page
			.getByRole("group", { name: "View" })
			.getByRole("button", { name: VIEW_NAMES[view].desktop });
	}
	await page.getByRole("button", { name: "View", exact: true }).click();
	return page.getByRole("button", { name: VIEW_NAMES[view].phone });
}

async function chooseView(
	page: Page,
	view: keyof typeof VIEW_NAMES,
): Promise<void> {
	await (await viewChoice(page, view)).click();
}

async function expectView(
	page: Page,
	view: keyof typeof VIEW_NAMES,
): Promise<void> {
	await expect(await viewChoice(page, view)).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	if (isPhone(page)) {
		await page.getByRole("button", { name: "Close the view menu" }).click();
	}
}

// The first visit of a tab has this blank page before it, so Back past the app lands there.
async function expectBackToLeave(page: Page): Promise<void> {
	await page.goBack();
	await expect(page).toHaveURL("about:blank");
}

async function expectNoMarkup(page: Page): Promise<void> {
	await expect(page.locator('img[src="x"]')).toHaveCount(0);
	expect(
		await page.evaluate(() => ({
			ran: "__pwned" in window,
			polluted: "polluted" in {},
		})),
	).toEqual({ ran: false, polluted: false });
}

async function store(page: Page, raw: string): Promise<void> {
	await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
		SETTINGS_KEY,
		raw,
	] as const);
}

const stored = (page: Page) =>
	page.evaluate(
		(key) => JSON.parse(localStorage.getItem(key) ?? "null"),
		SETTINGS_KEY,
	);

test.describe("the address", () => {
	test.beforeEach(async ({ page }) => serve(page));

	test("follows the day, view and search, and leaves today out", async ({
		page,
	}) => {
		await page.goto("/");
		await expectAddress(page, { view: "list" });
		const before = await entries(page);

		await dayButton(page, 2).click();
		await expectAddress(page, { view: "list", day: "2" });
		await dayButton(page, 1).click();
		await expectAddress(page, { view: "list" });
		await chooseView(page, "table");
		await expectAddress(page, { view: "table" });
		await searchBox(page).fill("railway radio");
		await expectAddress(page, { view: "table", q: "railway radio" });
		await searchBox(page).fill("");
		await expectAddress(page, { view: "table" });

		expect(await entries(page)).toBe(before);
	});

	test("opens the day, view, search and session of a shared link", async ({
		page,
	}) => {
		const link = { day: "2", view: "table", q: "second day", s: dayTwo.id };
		await page.goto(`/?${new URLSearchParams(link)}`);

		await expect(detailsTitle(page, dayTwo.title)).toBeVisible();
		await expectAddress(page, link);
		expect(await entryLayer(page)).toBeNull();

		await closeDetails(page);
		await expect(details(page)).toBeHidden();
		await expectAddress(page, { day: "2", view: "table", q: "second day" });
		await expect(dayButton(page, 2)).toHaveAttribute("aria-pressed", "true");
		await expect(searchBox(page)).toHaveValue("second day");
		await expect(row(page, dayTwo.title)).toBeVisible();
		await expectView(page, "table");
		await expectBackToLeave(page);
	});

	test("takes the day from the session a link names", async ({ page }) => {
		await page.goto(`/?view=table&s=${dayTwo.id}`);

		await expect(detailsTitle(page, dayTwo.title)).toBeVisible();
		await expectAddress(page, { view: "table", day: "2", s: dayTwo.id });
	});

	test("opens the day a link names, also with a session of another day", async ({
		page,
	}) => {
		for (const link of [
			{ day: "1", view: "table", s: dayTwo.id },
			{ day: "2", view: "table", s: railway.id },
		]) {
			await page.goto(`/?${new URLSearchParams(link)}`);
			await expect(details(page).getByRole("heading").first()).toBeVisible();
			await expect(dayButton(page, Number(link.day))).toHaveAttribute(
				"aria-pressed",
				"true",
			);
			await expectAddress(page, link);
		}
	});

	test("ignores values it does not know", async ({ page }) => {
		await page.goto("/?day=99&view=grid&s=no-such-session&q=");

		await expectAddress(page, { view: "list" });
		await expect(dayButton(page, 1)).toHaveAttribute("aria-pressed", "true");
		await expect(row(page, railway.title)).toBeVisible();
	});

	test("opens today after a reload on a later day, and keeps a chosen day", async ({
		page,
	}) => {
		const at = (now: string) => {
			const address = new URL(page.url());
			address.searchParams.set("now", now);
			return address.href;
		};
		const first = "2026-12-27T12:05";
		const second = "2026-12-28T12:05";
		const debug = { debug: "sample", view: "list" };
		await page.goto(`${DEBUG_URL}/?debug=sample&now=${first}`);
		await expectAddress(page, { ...debug, now: first });

		await page.goto(at(second));
		await expect(dayButton(page, 2)).toHaveAttribute("aria-pressed", "true");
		await expectAddress(page, { ...debug, now: second });

		await dayButton(page, 1).click();
		await expectAddress(page, { ...debug, now: second, day: "1" });
		await dayButton(page, 4).click();
		await expectAddress(page, { ...debug, now: second, day: "4" });
		const third = "2026-12-29T12:05";
		await page.goto(at(third));
		await expect(dayButton(page, 4)).toHaveAttribute("aria-pressed", "true");
		await expectAddress(page, { ...debug, now: third, day: "4" });
	});

	test("drops an unknown session at once when the sample is shown", async ({
		page,
	}) => {
		await page.goto(
			`${DEBUG_URL}/?debug=sample&now=2026-12-27T12:05&s=no-such-session`,
		);

		await expect(row(page, railway.title)).toBeVisible();
		await expectAddress(page, {
			debug: "sample",
			now: "2026-12-27T12:05",
			view: "list",
		});
	});

	for (const { arrives, fresh } of [
		{ arrives: true, fresh: payload },
		{ arrives: false, fresh: withoutCelestial },
	]) {
		test(`keeps a session the stored copy lacks until fresh data ${arrives ? "brings it" : "lacks it too"}`, async ({
			page,
		}) => {
			await mockSessions(page, withoutCelestial);
			await page.goto("/?view=table");
			await expect(row(page, railway.title)).toBeVisible();
			await expect
				.poll(() =>
					page.evaluate(async () => {
						const cache = await caches.open("sessions-data-v1");
						return (await cache.keys()).length;
					}),
				)
				.toBeGreaterThan(0);

			const request = Promise.withResolvers<Route>();
			await page.route("**/api/sessions", (route) => request.resolve(route));
			await page.goto(`/?view=table&s=${celestial.id}`);
			const held = await request.promise;
			await expect(row(page, railway.title)).toBeVisible();
			await expectAddress(page, { view: "table", s: celestial.id });
			await expect(details(page)).toBeHidden();

			await held.fulfill({ json: fresh });

			if (arrives) {
				await expect(detailsTitle(page, celestial.title)).toBeVisible();
				await expectAddress(page, { view: "table", s: celestial.id });
			} else {
				await expectAddress(page, { view: "table" });
				await expect(details(page)).toBeHidden();
			}
		});
	}

	test("shows hostile values as plain text", async ({ page }) => {
		const long = `${HOSTILE}${"x".repeat(4000)}`;
		await page.goto(
			`/?${new URLSearchParams([
				["q", long],
				["view", "__proto__"],
				["day", "__proto__"],
				["s", HOSTILE],
				["__proto__[polluted]", "1"],
			])}`,
		);

		await expect(searchBox(page)).toHaveValue(long);
		await expect(
			page.getByText(`No session on Day 1 matches “${long}”.`),
		).toBeVisible();
		await expect
			.poll(() => [params(page).s, params(page).day, params(page).view])
			.toEqual([undefined, undefined, "list"]);
		await expectNoMarkup(page);
	});
});

test.describe("Back", () => {
	test.beforeEach(async ({ page }) => {
		await serve(page);
		await page.goto("/?view=table");
		await expect(row(page, railway.title)).toBeVisible();
	});

	test("closes a session, however many were looked at", async ({ page }) => {
		if (laterInRoom === undefined) throw new Error("No later session");
		const before = await entries(page);

		await row(page, railway.title).click();
		await expect(detailsTitle(page, railway.title)).toBeVisible();
		await expectAddress(page, { view: "table", s: railway.id });
		expect(await entries(page)).toBe(before + 1);
		expect(await entryLayer(page)).toBe("details");

		await details(page)
			.getByRole("button", { name: laterInRoom.title })
			.click();
		await expectAddress(page, { view: "table", s: laterInRoom.id });
		expect(await entries(page)).toBe(before + 1);

		await page.goBack();
		await expect(details(page)).toBeHidden();
		await expectAddress(page, { view: "table" });
		expect(await entryLayer(page)).toBeNull();
		await expectBackToLeave(page);
	});

	test("has nothing left to undo after closing on screen", async ({ page }) => {
		await row(page, railway.title).click();
		await expectAddress(page, { view: "table", s: railway.id });

		await closeDetails(page);

		await expect(details(page)).toBeHidden();
		await expect.poll(() => entryLayer(page)).toBeNull();
		await expectAddress(page, { view: "table" });
		await expectBackToLeave(page);
	});

	test("keeps a search typed just before opening a session", async ({
		page,
	}) => {
		await searchBox(page).fill("railway");
		await row(page, railway.title).click();
		await expect(detailsTitle(page, railway.title)).toBeVisible();

		await page.goBack();

		await expect(details(page)).toBeHidden();
		await expect(searchBox(page)).toHaveValue("railway");
		await expectAddress(page, { view: "table", q: "railway" });
	});

	test.describe("on the desktop", () => {
		test.skip(
			({ viewport }) => (viewport?.width ?? 0) < 1080,
			"desktop layout only",
		);

		test("goes back and forward between days with a session open", async ({
			page,
		}) => {
			await row(page, railway.title).click();
			await expect.poll(() => entryLayer(page)).toBe("details");
			await dayButton(page, 2).click();
			await expect(detailsTitle(page, railway.title)).toBeVisible();
			const both = { view: "table", day: "2", s: railway.id };
			await expectAddress(page, both);

			await page.goBack();
			await expect(details(page)).toBeHidden();
			await expectAddress(page, { view: "table" });
			await expect(dayButton(page, 1)).toHaveAttribute("aria-pressed", "true");

			await page.goForward();
			await expect(detailsTitle(page, railway.title)).toBeVisible();
			await expectAddress(page, both);
			await expect(dayButton(page, 2)).toHaveAttribute("aria-pressed", "true");

			await page.reload();
			await expect(detailsTitle(page, railway.title)).toBeVisible();
			await expectAddress(page, both);

			await dayButton(page, 1).click();
			await expectAddress(page, { view: "table", s: railway.id });
		});

		test("keeps the new day when the session is closed on screen", async ({
			page,
		}) => {
			await row(page, railway.title).click();
			await expect.poll(() => entryLayer(page)).toBe("details");

			await dayButton(page, 2).click();
			await expect(detailsTitle(page, railway.title)).toBeVisible();
			await closeDetails(page);

			await expect(details(page)).toBeHidden();
			await expect.poll(() => entryLayer(page)).toBeNull();
			await expectAddress(page, { view: "table", day: "2" });
			await expect(dayButton(page, 2)).toHaveAttribute("aria-pressed", "true");
			await expectBackToLeave(page);
		});

		test("closes the Fields panel first, then the session", async ({
			page,
		}) => {
			await row(page, railway.title).click();
			await expect.poll(() => entryLayer(page)).toBe("details");
			await page.getByRole("button", { name: "Fields", exact: true }).click();
			await expect(fieldsDialog(page)).toBeVisible();

			await page.goBack();

			await expect(fieldsDialog(page)).toBeHidden();
			await expect.poll(() => entryLayer(page)).toBe("details");
			await expect(detailsTitle(page, railway.title)).toBeVisible();
			await expectAddress(page, { view: "table", s: railway.id });

			await page.goBack();

			await expect(details(page)).toBeHidden();
			await expectAddress(page, { view: "table" });
			await expectBackToLeave(page);
		});
	});

	test.describe("on the phone", () => {
		test.skip(
			({ viewport }) => (viewport?.width ?? 0) >= 1080,
			"phone layout only",
		);

		test("closes the filters", async ({ page }) => {
			const before = await entries(page);
			await openFilters(page);
			await expect.poll(() => entryLayer(page)).toBe("filters");
			expect(await entries(page)).toBe(before + 1);

			await page.goBack();

			await expect(filtersDialog(page)).toBeHidden();
			await expect.poll(() => entryLayer(page)).toBeNull();
			await expectBackToLeave(page);
		});

		test("has nothing left to undo after closing the filters on screen", async ({
			page,
		}) => {
			await openFilters(page);
			await filtersDialog(page)
				.getByRole("button", { name: /^Show \d+ sessions?$/ })
				.click();

			await expect(filtersDialog(page)).toBeHidden();
			await expect.poll(() => entryLayer(page)).toBeNull();
			await expectBackToLeave(page);
		});

		test("closes the Fields panel first, then the filters", async ({
			page,
		}) => {
			await openFilters(page);
			await filtersDialog(page)
				.getByRole("button", { name: "Edit filters" })
				.click();
			await expect(fieldsDialog(page)).toBeVisible();

			await page.goBack();

			await expect(fieldsDialog(page)).toBeHidden();
			await expect.poll(() => entryLayer(page)).toBe("filters");
			await expect(filtersDialog(page)).toBeVisible();

			await page.goBack();

			await expect(filtersDialog(page)).toBeHidden();
			await expectBackToLeave(page);
		});

		test("has no filters left once the window grows to desktop width", async ({
			page,
		}) => {
			const size = page.viewportSize() ?? { width: 390, height: 844 };
			await openFilters(page);

			await page.setViewportSize({ width: 1200, height: 800 });
			await expect(
				page.getByRole("complementary", { name: "Day and filters" }),
			).toBeVisible();
			await expect.poll(() => entryLayer(page)).toBeNull();
			await page.setViewportSize(size);

			await expect(
				page.getByRole("button", { name: "Filters", exact: true }),
			).toBeVisible();
			await expect(filtersDialog(page)).toBeHidden();
			await expectBackToLeave(page);
		});
	});
});

test("Back closes the list of skipped entries before what is under it", async ({
	page,
}) => {
	await page.goto(`${DEBUG_URL}/?debug=partial&view=table`);
	const layer = isPhone(page) ? "filters" : "details";
	const below = isPhone(page)
		? filtersDialog(page)
		: detailsTitle(page, railway.title);
	if (isPhone(page)) {
		await openFilters(page);
		await filtersDialog(page)
			.getByRole("button", { name: "3 could not be read" })
			.click();
	} else {
		await row(page, railway.title).click();
		await page.getByRole("button", { name: "Show which" }).click();
	}
	await expect(skippedDialog(page)).toBeVisible();

	await page.goBack();

	await expect(skippedDialog(page)).toBeHidden();
	await expect.poll(() => entryLayer(page)).toBe(layer);
	await expect(below).toBeVisible();

	await page.goBack();

	await expect(below).toBeHidden();
	await expect.poll(() => entryLayer(page)).toBeNull();
});

test.describe("typing in the search", () => {
	test("changes the address after a pause, not with every letter", async ({
		page,
	}) => {
		await serve(page);
		await page.addInitScript(() => {
			const replace = history.replaceState.bind(history);
			history.replaceState = (...args) => {
				document.documentElement.dataset.replaced = String(
					Number(document.documentElement.dataset.replaced ?? 0) + 1,
				);
				replace(...args);
			};
		});
		await page.goto("/");
		await expect(row(page, railway.title)).toBeVisible();
		const html = page.locator("html");
		const written = Number((await html.getAttribute("data-replaced")) ?? 0);
		const before = await entries(page);
		const text = "securing future railway radio";

		await searchBox(page).pressSequentially(text);

		await expectAddress(page, { view: "list", q: text });
		expect(
			Number(await html.getAttribute("data-replaced")) - written,
		).toBeLessThan(text.length / 3);
		expect(await entries(page)).toBe(before);
	});

	test("survives 130 letters typed fast in WebKit", async ({
		playwright,
		baseURL,
		viewport,
		hasTouch,
	}) => {
		const browser = await playwright.webkit.launch();
		try {
			const context = await browser.newContext({
				baseURL: String(baseURL),
				viewport,
				hasTouch,
				serviceWorkers: "block",
			});
			const page = await context.newPage();
			const errors: string[] = [];
			page.on("pageerror", (error) => errors.push(String(error)));
			page.on("console", (message) => {
				if (message.type() === "error") errors.push(message.text());
			});
			await serve(page);
			await page.goto("/");
			await expect(row(page, railway.title)).toBeVisible();
			const text = "abcdefghij".repeat(13);

			await searchBox(page).pressSequentially(text);

			await expectAddress(page, { view: "list", q: text });
			await expect(searchBox(page)).toHaveValue(text);
			expect(errors).toEqual([]);
		} finally {
			await browser.close();
		}
	});
});

test.describe("remembered settings", () => {
	test.beforeEach(async ({ page }) => serve(page));

	test("remember the last view, and a link's view wins over it", async ({
		page,
	}) => {
		await page.goto("/");
		await chooseView(page, "table");
		await expectAddress(page, { view: "table" });

		await page.goto("/");
		await expectAddress(page, { view: "table" });
		await expectView(page, "table");

		await page.goto("/?view=plan");
		await expectView(page, "plan");
		await page.goto("/");
		await expectAddress(page, { view: "plan" });
		await expectView(page, "plan");
	});

	test("keep the theme, the fields and the filters over a reload", async ({
		page,
	}) => {
		const controls = filterControls(page);
		const assembly = controls
			.getByRole("group", { name: "Type" })
			.getByRole("checkbox", { name: /^Assembly/ });
		const german = controls
			.getByRole("group", { name: "Language" })
			.getByRole("checkbox", { name: /^German/ });
		const finished = controls.getByRole("checkbox", { name: /^Show finished/ });
		const room = controls.getByRole("button", { name: /^Room/ });
		const fork = controls.getByRole("checkbox", { name: /^fork/ });
		const searchRoom = page.getByRole("checkbox", { name: "Search in Room" });
		const filterTrack = page.getByRole("checkbox", { name: "Filter by Track" });
		const openFields = async () => {
			await (
				isPhone(page)
					? controls.getByRole("button", { name: "Edit filters" })
					: page.getByRole("button", { name: "Fields", exact: true })
			).click();
			await expect(fieldsDialog(page)).toBeVisible();
		};
		const closeFields = async () => {
			await page.keyboard.press("Escape");
			await expect(fieldsDialog(page)).toBeHidden();
		};
		await page.goto("/?view=table");
		await expect(row(page, railway.title)).toBeVisible();

		await page
			.getByRole("button", { name: "Switch between light and dark" })
			.click();
		if (isPhone(page)) await openFilters(page);
		await openFields();
		await searchRoom.uncheck();
		await filterTrack.uncheck();
		await closeFields();
		await assembly.uncheck();
		await german.uncheck();
		await finished.check();
		await room.click();
		await fork.check();
		if (isPhone(page)) {
			await controls
				.getByRole("button", { name: /^Show \d+ sessions?$/ })
				.click();
			await expect.poll(() => entryLayer(page)).toBeNull();
		}

		await page.reload();

		await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
		await expect(row(page, celestial.title)).toBeVisible();
		await expect(row(page, railway.title)).toBeHidden();
		if (isPhone(page)) await openFilters(page);
		await openFields();
		await expect(searchRoom).not.toBeChecked();
		await expect(filterTrack).not.toBeChecked();
		await expect(
			page.getByRole("checkbox", { name: "Search in Title" }),
		).toBeChecked();
		await closeFields();
		await expect(assembly).not.toBeChecked();
		await expect(german).not.toBeChecked();
		await expect(finished).toBeChecked();
		await expect(controls.getByRole("button", { name: /^Track/ })).toHaveCount(
			0,
		);
		await room.click();
		await expect(fork).toBeChecked();
	});

	test("keep the saved sessions over a reload", async ({ page }) => {
		await page.goto("/?view=list");
		await star(page, railway.title).click();
		await expect(savedToggle(page, 1)).toBeVisible();

		await page.reload();

		await expect(savedToggle(page, 1)).toBeVisible();
		await expect(star(page, railway.title)).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		expect(await stored(page)).toMatchObject({
			version: 1,
			saved: [railway.id],
		});
	});

	test("replace only the parts that have the wrong type", async ({ page }) => {
		await page.goto("/");
		await store(
			page,
			JSON.stringify({
				version: 1,
				view: "table",
				theme: 42,
				fields: "all",
				filters: {
					languages: null,
					types: { assembly: false, official: "no" },
					facets: { room: "fork" },
					showFinished: "yes",
				},
				saved: [railway.id, 7, null],
			}),
		);

		await page.goto("/");

		await expectAddress(page, { view: "table" });
		await expect(savedToggle(page, 1)).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
		await expect(row(page, railway.title)).toBeVisible();
		if (isPhone(page)) await openFilters(page);
		const controls = filterControls(page);
		const type = controls.getByRole("group", { name: "Type" });
		await expect(
			type.getByRole("checkbox", { name: /^Assembly/ }),
		).not.toBeChecked();
		await expect(
			type.getByRole("checkbox", { name: /^Official/ }),
		).toBeChecked();
		await expect(
			controls.getByRole("checkbox", { name: /^Show finished/ }),
		).not.toBeChecked();
		await expect(controls.getByRole("button", { name: /^Room/ })).toContainText(
			"Any",
		);
	});

	for (const [what, raw] of [
		["text that is not JSON", "{not json"],
		["a list", "[1,2]"],
		[
			"another version",
			JSON.stringify({ version: 2, view: "table", saved: [railway.id] }),
		],
	] as const) {
		test(`start afresh from ${what}`, async ({ page }) => {
			await page.goto("/");
			await store(page, raw);

			await page.goto("/");

			await expectAddress(page, { view: "list" });
			await expect(savedToggle(page, 0)).toBeVisible();
			await expect(row(page, railway.title)).toBeVisible();
			await star(page, railway.title).click();
			await expect
				.poll(() => stored(page))
				.toMatchObject({ version: 1, saved: [railway.id] });
		});
	}

	test("treat hostile values as plain text", async ({ page }) => {
		const huge = "x".repeat(100_000);
		const text = JSON.stringify(HOSTILE);
		await page.goto("/");
		// Written by hand: an object literal cannot hold a key named __proto__.
		await store(
			page,
			`{"version":1,"view":"__proto__","theme":${text},"__proto__":{"polluted":1},
			"fields":{"show":["__proto__","title"],"search":[${text},"title"],"filter":["constructor","room"]},
			"filters":{"__proto__":{"polluted":1},"facets":{"__proto__":["a"],"constructor":["b"],"room":[${text},"${huge}"]}},
			"saved":["__proto__",${text},"${huge}"]}`,
		);

		await page.goto("/");

		await expectAddress(page, { view: "list" });
		await expect(savedToggle(page, 0)).toBeVisible();
		await expect(
			page.getByText("Your filters hide every session."),
		).toBeVisible();
		if (isPhone(page)) await openFilters(page);
		const controls = filterControls(page);
		await controls.getByRole("button", { name: /^Room/ }).click();
		await expect(
			controls.getByRole("checkbox", { name: new RegExp(escaped(HOSTILE)) }),
		).toBeChecked();
		await expectNoMarkup(page);
	});
});
