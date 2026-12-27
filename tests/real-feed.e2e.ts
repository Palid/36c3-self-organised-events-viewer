import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Browser, Locator, Page } from "@playwright/test";
import { MAIN_HALLS } from "../src/core/fields";
import type { Payload, View, WireSession } from "../src/core/types";
import { expect, fixClock, NOON, test } from "./support/app";
import { PREVIEW_URL } from "./support/servers";

const SESSIONS_ROUTE = "**/api/sessions";
const STALL_LIMIT = 2_000;
const HUB_LINK = /^Open on the hub: /;
const DETAILS_BUTTON = /^Details: /;

const DESKTOP_VIEWS: [View, string][] = [
	["list", "List"],
	["table", "Table"],
	["plan", "Fahrplan"],
];
const PHONE_VIEWS: [View, string][] = [
	["list", "List"],
	["table", "Condensed"],
	["plan", "Fahrplan"],
];

interface Answer {
	status: number;
	body: string;
}

let answer: Answer;
let payload: Payload;

// The preview server does not keep a failed answer, so only this function may ever let a request through.
async function askTheFeed(browser: Browser): Promise<Answer> {
	const context = await browser.newContext({
		baseURL: PREVIEW_URL,
		serviceWorkers: "block",
	});
	let asked = false;
	await context.route(SESSIONS_ROUTE, (route) => {
		if (asked) return route.abort();
		asked = true;
		return route.continue();
	});
	try {
		const page = await context.newPage();
		const answered = page.waitForResponse(SESSIONS_ROUTE, { timeout: 30_000 });
		await page.goto("/");
		const response = await answered;
		return { status: response.status(), body: await response.text() };
	} catch (error) {
		return { status: 0, body: String(error) };
	} finally {
		await context.close();
	}
}

test.beforeAll(async ({ browser }, testInfo) => {
	testInfo.setTimeout(60_000);
	// Named after the runner, so that all workers of one run share one answer.
	const directory = testInfo.project.outputDir;
	const file = join(directory, `real-feed-${process.ppid}.json`);
	mkdirSync(directory, { recursive: true });
	let first = true;
	try {
		writeFileSync(`${file}.lock`, "", { flag: "wx" });
	} catch {
		first = false;
	}
	if (first) {
		writeFileSync(`${file}.part`, JSON.stringify(await askTheFeed(browser)));
		renameSync(`${file}.part`, file);
	}
	await expect.poll(() => existsSync(file), { timeout: 45_000 }).toBe(true);
	answer = JSON.parse(readFileSync(file, "utf8"));
	if (answer.status !== 200) {
		throw new Error(
			`The public feed could not be reached, so the app was not checked against the real schedule. /api/sessions answered ${answer.status}: ${answer.body.slice(0, 300)}`,
		);
	}
	payload = JSON.parse(answer.body);
});

test.beforeEach(async ({ context, page }) => {
	await fixClock(page, NOON);
	const date = new Date(NOON);
	await context.route(SESSIONS_ROUTE, (route) =>
		route.fulfill({
			body: answer.body,
			contentType: "application/json",
			headers: {
				date: date.toUTCString(),
				"x-generated-at": date.toISOString(),
			},
		}),
	);
});

const berlinDate = new Intl.DateTimeFormat("en-CA", {
	timeZone: "Europe/Berlin",
});
const berlinTime = new Intl.DateTimeFormat("en-GB", {
	timeZone: "Europe/Berlin",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

// A congress day runs until 06:00, worked out here without the app's own day numbers.
const congressDate = (s: WireSession): string =>
	berlinDate.format(Date.parse(s.start) - 6 * 3_600_000);

const sessionsOn = (day: number): WireSession[] => {
	const date = payload.days.find(({ index }) => index === day)?.date;
	return payload.sessions.filter((s) => congressDate(s) === date);
};

const shownIn = (view: View, day: number): WireSession[] =>
	sessionsOn(day).filter((s) => view !== "plan" || MAIN_HALLS.includes(s.room));

const busiestDay = (): number =>
	payload.days
		.map(({ index }) => index)
		.reduce((a, b) => (sessionsOn(b).length > sessionsOn(a).length ? b : a));

async function openEverything(page: Page, view: View): Promise<void> {
	await page.addInitScript((view) => {
		const settings = {
			version: 1,
			view,
			filters: {
				languages: { en: true, de: true, other: true },
				showFinished: true,
			},
		};
		localStorage.setItem("sessions-settings", JSON.stringify(settings));
	}, view);
	await page.goto("/");
	await expect(page.getByRole("group", { name: "Day" })).toBeVisible();
}

const dayButton = (page: Page, day: number): Locator =>
	page
		.getByRole("group", { name: "Day" })
		.getByRole("button", { name: new RegExp(`Day ${day}\\b`) });

async function selectDay(page: Page, day: number): Promise<void> {
	await dayButton(page, day).click();
	await expect(dayButton(page, day)).toHaveAttribute("aria-pressed", "true");
}

async function chooseView(
	page: Page,
	name: string,
	phone: boolean,
): Promise<void> {
	if (phone) {
		await page.getByRole("button", { name: "View", exact: true }).click();
		await page.getByRole("button", { name: new RegExp(`^${name} `) }).click();
	} else {
		await page
			.getByRole("group", { name: "View" })
			.getByRole("button", { name })
			.click();
	}
}

const openers = (page: Page, view: View, phone: boolean): Locator =>
	view === "table" && !phone
		? page.getByRole("table").getByRole("button", { name: DETAILS_BUTTON })
		: page
				.getByRole("main")
				.getByRole("heading", { level: 3 })
				.getByRole("button");

const hubAddresses = (scope: Locator): Promise<string[]> =>
	scope
		.getByRole("link", { name: HUB_LINK })
		.evaluateAll((links) =>
			links.map((link) => link.getAttribute("href") ?? ""),
		);

async function expectSessionsOfDay(
	page: Page,
	view: View,
	day: number,
	phone: boolean,
): Promise<void> {
	const expected = shownIn(view, day);
	expect(expected.length, `sessions on Day ${day}`).toBeGreaterThan(0);
	if (view === "list") {
		const more = page.getByRole("button", { name: /^Show \d+ more on now/ });
		if (await more.isVisible()) await more.click();
	}
	await expect(openers(page, view, phone)).toHaveCount(expected.length);
	if (view === "table" && !phone) {
		const shown = await hubAddresses(page.getByRole("table"));
		expect(shown.sort()).toEqual(expected.map((s) => s.url).sort());
	} else {
		const shown = await page
			.getByRole("main")
			.getByRole("heading", { level: 3 })
			.allTextContents();
		expect(shown.sort()).toEqual(expected.map((s) => s.title).sort());
	}
}

async function expectNoSidewaysScroll(page: Page, list = true): Promise<void> {
	await expect
		.poll(() =>
			page.evaluate((list) => {
				const root = document.documentElement;
				const wide = [root, ...document.querySelectorAll("main, main div")]
					.filter((element) => element === root || list)
					.filter(
						(element) =>
							element === root ||
							["auto", "scroll"].includes(getComputedStyle(element).overflowX),
					)
					.filter((element) => element.scrollWidth > element.clientWidth);
				return wide.map((element) => element.className || element.tagName);
			}, list),
		)
		.toEqual([]);
}

async function expectToOpen(
	page: Page,
	opener: Locator,
	phone: boolean,
): Promise<void> {
	const title = await opener.evaluate(
		(button) =>
			button.getAttribute("aria-label")?.replace("Details: ", "") ??
			button.textContent,
	);
	const addresses = payload.sessions
		.filter((s) => s.title === title)
		.map((s) => s.url);
	await opener.click();
	const details = page.getByRole(phone ? "dialog" : "complementary", {
		name: "Session details",
	});
	await expect(details.getByRole("heading", { level: 2 })).toHaveText(
		title ?? "",
		{ useInnerText: false },
	);
	const link = details.getByRole("link", { name: HUB_LINK });
	await expect
		.poll(async () =>
			addresses.includes((await link.getAttribute("href")) ?? ""),
		)
		.toBe(true);
}

test.describe("the schedule", () => {
	test.skip(({ viewport }) => viewport?.width !== 1440, "checked once");

	test("has over a thousand sessions of every type", () => {
		expect(payload.sessions.length).toBeGreaterThan(1_000);
		for (const type of ["official", "assembly", "sos"]) {
			const count = payload.sessions.filter((s) => s.type === type).length;
			expect(count, `${type} sessions`).toBeGreaterThan(0);
		}
	});

	test("has four days, each with sessions, that change at 06:00", () => {
		expect(payload.days).toHaveLength(4);
		for (const { index } of payload.days) {
			expect(sessionsOn(index).length, `Day ${index}`).toBeGreaterThan(0);
		}
		const misplaced = payload.sessions.filter(
			(s) =>
				payload.days.find(({ index }) => index === s.day)?.date !==
				congressDate(s),
		);
		expect(misplaced.map((s) => `${s.start} ${s.title}`)).toEqual([]);
	});

	test("gives every session a title, a start and its own hub link", () => {
		const incomplete = payload.sessions.filter(
			(s) =>
				!s.title.trim() ||
				Number.isNaN(Date.parse(s.start)) ||
				!s.url.startsWith("http"),
		);
		expect(incomplete).toEqual([]);
		const links = Map.groupBy(payload.sessions, (s) => s.url);
		const repeated = [...links].filter(([, sessions]) => sessions.length > 1);
		expect(repeated.map(([url]) => url)).toEqual([]);
	});

	test("has English, German and other languages", async ({ page }) => {
		await openEverything(page, "list");
		const group = page.getByRole("group", { name: "Language" });
		for (const language of ["English", "German", "Other"]) {
			await expect(
				group.getByRole("checkbox", {
					name: new RegExp(`^${language}\\s*[1-9]`),
				}),
			).toBeVisible();
		}
	});

	test("is counted by type and in total as it arrived", async ({ page }) => {
		await openEverything(page, "list");
		const sidebar = page.getByRole("complementary", {
			name: "Day and filters",
		});
		await expect(sidebar).toContainText(
			`${payload.sessions.length.toLocaleString("en-GB")} sessions`,
		);
		const types = [
			["official", "Official"],
			["assembly", "Assembly"],
			["sos", "Self-organized"],
		];
		for (const { index } of payload.days) {
			await selectDay(page, index);
			for (const [type, label] of types) {
				const count = sessionsOn(index).filter((s) => s.type === type).length;
				await expect(
					sidebar.getByRole("checkbox", {
						name: new RegExp(`^${label}\\s*${count}$`),
					}),
				).toBeVisible();
			}
		}
	});

	test("says which entries could not be read, if any", async ({ page }) => {
		await openEverything(page, "list");
		const show = page.getByRole("button", { name: "Show which" });
		if (payload.skipped.length === 0) {
			await expect(show).toHaveCount(0);
			return;
		}
		await show.click();
		const dialog = page.getByRole("dialog", {
			name: "Sessions that could not be read",
		});
		await expect(dialog.getByRole("listitem")).toHaveText(
			payload.skipped.map(({ label, reason }) => `${label}: ${reason}`),
		);
	});
});

function useTheApp(views: [View, string][], phone: boolean): void {
	for (const [view, name] of views) {
		test(`shows every day in ${name}`, async ({ page }) => {
			test.slow();
			await openEverything(page, "list");
			await chooseView(page, name, phone);
			for (const { index } of payload.days) {
				await selectDay(page, index);
				await expectSessionsOfDay(page, view, index, phone);
				await expectNoSidewaysScroll(page, phone || view === "list");
			}
		});

		test(`opens the first, a middle and the last session in ${name}`, async ({
			page,
		}) => {
			test.slow();
			await openEverything(page, view);
			for (const { index } of payload.days) {
				await selectDay(page, index);
				await expectSessionsOfDay(page, view, index, phone);
				const all = openers(page, view, phone);
				const count = await all.count();
				for (const position of [0, Math.floor(count / 2), count - 1]) {
					await expectToOpen(page, all.nth(position), phone);
					await expectNoSidewaysScroll(page, phone || view === "list");
					if (phone) {
						await page.getByRole("button", { name: "All sessions" }).click();
						await expect(page.getByRole("dialog")).toHaveCount(0);
					} else if (view !== "list") {
						await page.getByRole("button", { name: "Close details" }).click();
					}
				}
			}
		});

		test(`jumps to every time of the busiest day in ${name}`, async ({
			page,
		}) => {
			test.slow();
			await openEverything(page, view);
			const day = busiestDay();
			await selectDay(page, day);
			await expectSessionsOfDay(page, view, day, phone);
			const bar = page.getByRole("navigation", { name: "Jump to a time" });
			const labels = await bar.getByRole("button").allTextContents();
			expect(labels.length).toBeGreaterThan(3);
			for (const label of labels) {
				await bar.getByRole("button", { name: label, exact: true }).click();
				await expect(bar.getByRole("button", { pressed: true })).toHaveText([
					label,
				]);
				const landed = page.getByRole("main").locator(":focus");
				await expect(landed).toBeInViewport();
				if (view === "plan" || !/^\d\d:00$/.test(label)) continue;
				const title = await landed.evaluate(
					(element) =>
						element.getAttribute("aria-label")?.replace("Details: ", "") ??
						element.textContent,
				);
				const hours = sessionsOn(day)
					.filter((s) => s.title === title)
					.map((s) => `${berlinTime.format(new Date(s.start)).slice(0, 2)}:00`);
				expect(hours, `${label} leads to "${title}"`).toContain(label);
			}
		});
	}

	test("finds a common word on every day", async ({ page }) => {
		test.slow();
		const word = "chaos";
		await openEverything(page, "list");
		await page.getByRole("searchbox", { name: /^Search sessions/ }).fill(word);
		const titles = page.getByRole("main").getByRole("heading", { level: 3 });
		let found = 0;
		for (const { index } of payload.days) {
			await selectDay(page, index);
			const day = sessionsOn(index);
			const named = day
				.map((s) => s.title)
				.filter((title) => title.toLowerCase().includes(word));
			await expect
				.poll(async () => {
					const shown = await titles.allTextContents();
					return (
						shown.length < day.length &&
						named.every((title) => shown.includes(title))
					);
				})
				.toBe(true);
			found += await titles.count();
			await expectNoSidewaysScroll(page);
		}
		expect(found).toBeGreaterThan(0);
	});

	test("scrolls and opens the busiest day without a long stall", async ({
		page,
	}, testInfo) => {
		test.slow();
		const day = busiestDay();
		await openEverything(page, "table");
		const all = openers(page, "table", phone);
		let started = Date.now();
		await selectDay(page, day);
		await expect(all).toHaveCount(sessionsOn(day).length);
		const switched = Date.now() - started;

		let slowest = 0;
		let left = 1;
		while (left > 0) {
			started = Date.now();
			left = await page.evaluate(async () => {
				const list = [...document.querySelectorAll("main, main div")].find(
					(element) =>
						element.scrollHeight > element.clientHeight &&
						["auto", "scroll"].includes(getComputedStyle(element).overflowY),
				);
				if (!list) throw new Error("the list does not scroll");
				list.scrollTop += list.clientHeight;
				await new Promise((done) =>
					requestAnimationFrame(() => requestAnimationFrame(done)),
				);
				return list.scrollHeight - list.clientHeight - list.scrollTop;
			});
			slowest = Math.max(slowest, Date.now() - started);
		}
		await expect(all.last()).toBeInViewport();

		started = Date.now();
		await expectToOpen(page, all.last(), phone);
		const opened = Date.now() - started;

		testInfo.annotations.push({
			type: "timing",
			description: `${sessionsOn(day).length} sessions: day ${switched} ms, slowest scroll step ${slowest} ms, open ${opened} ms`,
		});
		expect(slowest, "slowest scroll step in ms").toBeLessThan(STALL_LIMIT);
		expect(opened, "opening a session in ms").toBeLessThan(STALL_LIMIT);
	});
}

test.describe("on a computer", () => {
	test.skip(({ hasTouch }) => hasTouch, "desktop layout only");

	useTheApp(DESKTOP_VIEWS, false);

	test("sorts the busiest day by every column", async ({ page }) => {
		test.slow();
		const day = busiestDay();
		await openEverything(page, "table");
		await selectDay(page, day);
		await expectSessionsOfDay(page, "table", day, false);
		const table = page.getByRole("table");
		const byTime = await hubAddresses(table);
		const keys: Record<string, (s: WireSession) => string | number> = {
			Date: (s) => Date.parse(s.start),
			Title: (s) => s.title.toLowerCase(),
			Duration: (s) => s.minutes,
			Room: (s) => s.room.toLowerCase(),
		};
		const columns = table.getByRole("columnheader").filter({
			has: page.getByRole("button"),
		});
		const names = (await columns.getByRole("button").allTextContents()).map(
			(text) => text.replace(/[↑↓]/, "").trim(),
		);
		expect(names).toEqual(expect.arrayContaining(Object.keys(keys)));
		for (const [index, name] of names.entries()) {
			const column = columns.nth(index);
			for (let click = 0; click < 2; click++) {
				const before = await column.getAttribute("aria-sort");
				const next = before === "ascending" ? "descending" : "ascending";
				await column.getByRole("button").click();
				await expect(column).toHaveAttribute("aria-sort", next);
				const shown = await hubAddresses(table);
				expect([...shown].sort()).toEqual([...byTime].sort());
				const key = keys[name];
				if (!key) continue;
				const byUrl = new Map(payload.sessions.map((s) => [s.url, key(s)]));
				const values = shown.map((url) => byUrl.get(url) ?? "");
				const unordered = await page.evaluate(
					({ values, direction }) =>
						values.findIndex((value, at) => {
							const last = values[at - 1];
							if (last === undefined || value === "") return false;
							if (last === "") return true;
							const order =
								typeof value === "string"
									? String(last).localeCompare(value)
									: Number(last) - value;
							return order * direction > 0;
						}),
					{ values, direction: next === "ascending" ? 1 : -1 },
				);
				expect(unordered, `${name} ${next}: first row out of order`).toBe(-1);
			}
		}
		await page.getByRole("button", { name: "Back to time order" }).click();
		await expect.poll(() => hubAddresses(table)).toEqual(byTime);
		await expectNoSidewaysScroll(page, false);
	});
});

test.describe("on a phone", () => {
	test.skip(({ hasTouch }) => !hasTouch, "phone layout only");

	useTheApp(PHONE_VIEWS, true);
});
