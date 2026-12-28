import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import type { Payload, WireSession } from "../src/core/types";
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

const real = sample as Payload;

const session = (
	id: string,
	title: string,
	start: string,
	minutes: number,
	more: Partial<WireSession> = {},
): WireSession => ({
	id,
	title,
	start: `2026-12-${start}:00+01:00`,
	minutes,
	day: 1,
	room: "fork",
	type: "assembly",
	languages: ["en"],
	speakers: [],
	recorded: null,
	interpretations: [],
	format: "Workshop",
	url: `https://events.ccc.de/congress/2026/hub/en/event/${id}/`,
	...more,
});

const night = session("night", "Workshop through the night", "27T11:00", 1800);
const lounge = session("lounge", "Lounge open all days", "27T13:00", 4800, {
	room: "modify",
});
const monday = session("monday", "Breakfast on Monday", "28T10:00", 60, {
	day: 2,
	room: "inspect",
});
const LONG = [night, lounge];
const payload: Payload = {
	...real,
	sessions: [...real.sessions, ...LONG, monday],
};

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1080;

async function open(
	page: Page,
	search = "",
	{ time = NOON, saved = [] as string[] } = {},
): Promise<void> {
	await page.addInitScript(
		(settings) => localStorage.setItem("sessions-settings", settings),
		JSON.stringify({ version: 1, saved }),
	);
	await fixClock(page, time);
	await mockSessions(page, payload);
	await openApp(page, search);
	await expect(main(page).locator(".cover").first()).toBeAttached();
}

const main = (page: Page) => page.locator("main");
const opener = (page: Page, { id }: WireSession) =>
	main(page).locator(`[data-session="${id}"]`);
const entry = (page: Page, one: WireSession) =>
	main(page)
		.locator("article, tbody tr")
		.filter({ has: page.locator(`[data-session="${one.id}"]`) });
const details = (page: Page) =>
	isPhone(page)
		? page.getByRole("dialog")
		: page.getByRole("complementary", { name: "Session details" });

async function showAllOnNow(page: Page): Promise<void> {
	await main(page)
		.getByRole("button", { name: /more on now/ })
		.click();
}

const pageExcess = (page: Page) =>
	page.evaluate(
		() =>
			document.documentElement.scrollWidth -
			document.documentElement.clientWidth,
	);

test("the list says when a long session ends or how long it lasts", async ({
	page,
}) => {
	await open(page);
	await showAllOnNow(page);
	await expect(entry(page, night)).toContainText("until Mon 17:00");
	await expect(entry(page, lounge)).toContainText("3 days 8 h");
	expect(await pageExcess(page)).toBe(0);
});

async function openMonday(
	page: Page,
	time: string,
	search = "",
): Promise<void> {
	await mockSessions(page, payload);
	await page.goto(`${DEBUG_URL}/?now=2026-12-28T${time}${search}`);
	await expect(page.getByRole("button", { name: /^Day 2/ })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
}

test("a long session is on now on a later day until it ends", async ({
	page,
}) => {
	await openMonday(page, "16:35");
	const onNow = main(page)
		.locator("section")
		.filter({ has: page.getByRole("heading", { name: "On now" }) });
	await expect(onNow.getByRole("article")).toHaveCount(2);
	await expect(entry(page, night)).toContainText(
		"Day 1, Sun 11:00 to Mon 17:00",
	);
	await expect(entry(page, night)).toContainText("25 min left");
	await expect(entry(page, lounge)).toContainText(
		"Day 1, Sun 13:00 to Wed 21:00",
	);
	await expect(entry(page, lounge)).toContainText("until Wed 21:00");
	expect(await pageExcess(page)).toBe(0);

	await openMonday(page, "17:00");
	await expect(opener(page, lounge)).toBeVisible();
	await expect(opener(page, night)).toHaveCount(0);

	await page.getByRole("button", { name: /^Day 1/ }).click();
	await page.goto(`${DEBUG_URL}/?now=2026-12-28T17:00&day=1&q=through`);
	await expect(entry(page, night)).toContainText("over since Mon 17:00");
	await expect(entry(page, night)).not.toContainText("Day 1,");
});

test("a long session appears on no day but its own and the current one", async ({
	page,
}) => {
	await openMonday(page, "12:05");
	await expect(opener(page, night)).toBeVisible();
	await page.getByRole("button", { name: /^Day 3/ }).click();
	await expect(opener(page, night)).toHaveCount(0);
	await page.getByRole("button", { name: /^Day 1/ }).click();
	await expect(entry(page, night)).toContainText("until Mon 17:00");
	await expect(entry(page, night)).not.toContainText("Day 1,");
});

test("a long session opens on the later day, also from its address", async ({
	page,
}) => {
	await openMonday(page, "12:05");
	await opener(page, night).click();
	const expectOpen = async () => {
		await expect(details(page)).toContainText("Day 1, Sun 11:00 to Mon 17:00");
		await expect(
			page.locator(".day-buttons__day", { hasText: "Day 2" }),
		).toHaveAttribute("aria-pressed", "true");
	};
	await expectOpen();
	await expect
		.poll(() => new URL(page.url()).searchParams.get("s"))
		.toBe(night.id);
	await page.reload();
	await expectOpen();
});

test("the address of a session still running leads to its start day once it has ended", async ({
	page,
}) => {
	await openMonday(page, "12:05");
	await opener(page, night).click();
	await expect(details(page)).toContainText("Day 1, Sun 11:00 to Mon 17:00");
	const address = () => new URL(page.url()).searchParams;
	await expect.poll(() => address().get("s")).toBe(night.id);
	expect(address().get("day")).toBeNull();

	await page.evaluate(() =>
		localStorage.setItem(
			"sessions-settings",
			JSON.stringify({
				version: 1,
				filters: {
					languages: { en: true, de: true, other: true },
					types: { official: true, assembly: true, sos: true, other: true },
					facets: {},
					showFinished: true,
				},
			}),
		),
	);
	const link = new URL(page.url());
	link.searchParams.set("now", "2026-12-28T18:00");
	await page.goto(link.href);
	await expect(details(page)).toContainText("11:00 to Mon 17:00");
	await expect(details(page)).not.toContainText("Day 1,");
	await expect(
		page.locator(".day-buttons__day", { hasText: "Day 1" }),
	).toHaveAttribute("aria-pressed", "true");
	await expect(entry(page, night)).toContainText("over since Mon 17:00");

	if (isPhone(page)) {
		await details(page).getByRole("button", { name: "All sessions" }).click();
		await expect(details(page)).toHaveCount(0);
	} else {
		await details(page).getByRole("heading", { level: 2 }).focus();
		await page.keyboard.press("Escape");
	}
	await expect(opener(page, night)).toBeFocused();
	await expect(opener(page, night)).toBeInViewport();
});

test("the button of a row that names its day is no higher than the row", async ({
	page,
}) => {
	test.skip(isPhone(page), "the phone has no table");
	const devtools = await page.context().newCDPSession(page);
	await devtools.send("Page.enable");
	for (const size of [16, 24, 32]) {
		await devtools.send("Page.setFontSizes", { fontSizes: { standard: size } });
		await openMonday(page, "12:05", "&view=table");
		await expect(page.locator("html")).toHaveCSS("font-size", `${size}px`);
		const row = await entry(page, night).boundingBox();
		const button = await opener(page, night).boundingBox();
		if (!row || !button) throw new Error("not on screen");
		// The browser rounds the height of a row to whole pixels.
		expect(Math.abs(button.height - row.height)).toBeLessThan(1);

		const start = await entry(page, night)
			.locator(".is-date")
			.evaluate((cell) => {
				const text = document.createRange();
				text.selectNodeContents(
					cell.querySelector(".table-view__day-and-time") ?? cell,
				);
				const tops = [...text.getClientRects()].map(({ top }) => top);
				return {
					lines: new Set(tops).size,
					right: text.getBoundingClientRect().right,
					cellRight: cell.getBoundingClientRect().right,
					nextLeft: cell.nextElementSibling?.getBoundingClientRect().left,
				};
			});
		expect(start.lines).toBe(2);
		expect(start.right).toBeLessThanOrEqual(start.cellRight);
		expect(start.right).toBeLessThanOrEqual(Number(start.nextLeft));
	}
});

test("without the Date column a long session has the row of any other", async ({
	page,
}) => {
	test.skip(isPhone(page), "the phone has no table");
	await page.addInitScript(() =>
		localStorage.setItem(
			"sessions-settings",
			JSON.stringify({ version: 1, fields: { show: ["title", "room"] } }),
		),
	);
	await openMonday(page, "10:30", "&view=table");
	await expect(entry(page, night)).toContainText(night.title);
	await expect(entry(page, night)).not.toContainText("11:00");
	await expect(entry(page, night).locator(".is-date")).toHaveCount(0);
	const usual = await opener(page, monday).boundingBox();
	const button = await opener(page, night).boundingBox();
	expect(button?.height).toBeGreaterThan(0);
	expect(button?.height).toBe(usual?.height);
});

test("the other views name the day a long session started", async ({
	page,
}) => {
	await openMonday(page, "10:30", "&view=table");
	await expect(entry(page, night)).toContainText("Sun 11:00");
	await expect(entry(page, lounge)).toContainText("Sun 13:00");
	if (!isPhone(page)) {
		await expect(
			entry(page, night).getByRole("cell", { name: "Sun 11:00" }),
		).toHaveAttribute("title", "Day 1, Sun 11:00 to Mon 17:00");
		const start = entry(page, night).locator(".is-date");
		const excess = await start.evaluate((cell) => {
			const text = document.createRange();
			text.selectNodeContents(cell);
			return (
				text.getBoundingClientRect().right - cell.getBoundingClientRect().right
			);
		});
		expect(excess).toBeLessThanOrEqual(0);
		expect((await start.boundingBox())?.height).toBe(
			(await entry(page, monday).locator(".is-date").boundingBox())?.height,
		);
	}
	expect(await pageExcess(page)).toBe(0);

	await openMonday(page, "12:05", "&view=plan");
	if (isPhone(page)) {
		await expect(entry(page, night)).toContainText("Sun 11:00");
	} else {
		await expect(
			main(page).getByRole("article", {
				name: `${night.title} Day 1, Sun 11:00 to Mon 17:00 fork`,
			}),
		).toBeVisible();
		await expect(main(page).locator("[data-j]").first()).toHaveText("10:00");
	}
	expect(await pageExcess(page)).toBe(0);
});

test("a finished long session names the day it ended", async ({ page }) => {
	await open(page, `?day=1&q=${encodeURIComponent(night.title)}`, {
		time: "2026-12-28T17:00:00+01:00",
	});
	await expect(entry(page, night)).toContainText("over since Mon 17:00");
});

test("the table and the condensed list show the length in days", async ({
	page,
}) => {
	await open(page, "?view=table");
	await expect(entry(page, lounge)).toContainText("3 days 8 h");
	if (isPhone(page)) {
		await expect(entry(page, night)).toContainText("until Mon 17:00");
	} else {
		await expect(
			entry(page, night).getByRole("cell", { name: "1 day 6 h" }),
		).toHaveAttribute("title", "1 day 6 h, until Mon 17:00");
	}
	expect(await pageExcess(page)).toBe(0);
});

test("the details give the day of the end and what overpaps", async ({
	page,
}) => {
	await open(page, `?s=${night.id}`, { saved: [lounge.id, monday.id] });
	const shown = details(page);
	await expect(shown).toContainText("Assembly session, 1 day 6 h");
	await expect(shown).toContainText("11:00 to Mon 17:00");
	await expect(shown).toContainText("1 day 4 h 55 min left");
	await expect(shown).toContainText("Would overpap 2 saved sessions");
	await expect(shown).toContainText("Sun 13:00 to Wed 21:00");
	await expect(shown).toContainText("Mon 10:00 to 11:00");
	await expect(shown).toContainText("Its first 28 h run during this one.");
	await expect(shown).toContainText("All of it runs during this one.");
	await expect(shown).not.toContainText("Next in this room");
	const cutOff = await shown.locator("*").evaluateAll((all) =>
		all
			.filter(
				(element) =>
					// The overlap block reaches past this wrapper on purpose, to the edges of the pane.
					!element.matches(".details-body") &&
					element.clientWidth > 0 &&
					element.scrollWidth > element.clientWidth,
			)
			.map((element) => element.outerHTML),
	);
	expect(cutOff).toEqual([]);
	expect(await pageExcess(page)).toBe(0);

	await shown.getByRole("button", { name: monday.title, exact: true }).click();
	await expect(shown).toContainText("Overpaps a saved session");
	await expect(shown).toContainText(
		"It runs before, during and after this one.",
	);
});

test.describe("Fahrplan", () => {
	test("ends a long block with the grid and gives its real end", async ({
		page,
	}) => {
		test.skip(isPhone(page), "the phone shows cards");
		await open(page, "?view=plan");
		const hours = main(page).locator(".plan-grid__hours");
		const grid = await hours.boundingBox();
		if (!grid) throw new Error("not on screen");
		await expect(hours.locator("[data-j]").last()).toHaveText("20:00");

		for (const [one, end] of [
			[night, "11:00 to Mon 17:00"],
			[lounge, "13:00 to Wed 21:00"],
		] as const) {
			await expect(
				main(page).getByRole("article", {
					name: `${one.title} ${end} ${one.room}`,
				}),
			).toBeVisible();
			const box = await entry(page, one).boundingBox();
			if (!box) throw new Error("not on screen");
			expect(box.y).toBeGreaterThanOrEqual(grid.y);
			expect(box.y + box.height).toBeLessThanOrEqual(grid.y + grid.height);
			expect(box.y + box.height).toBeGreaterThan(grid.y + grid.height - 8);

			const when = entry(page, one).getByText(end);
			const hidden = await when.evaluate((element) => [
				element.scrollWidth - element.clientWidth,
				element.scrollHeight - element.clientHeight,
			]);
			expect(hidden).toEqual([0, 0]);
		}
		expect(await pageExcess(page)).toBe(0);
	});

	test("shows a long session as one card on the phone", async ({ page }) => {
		test.skip(!isPhone(page), "the desktop shows a grid");
		await open(page, "?view=plan");
		await expect(entry(page, night)).toContainText("until Mon 17:00");
		await expect(entry(page, lounge)).toContainText("3 days 8 h");
		for (const one of LONG) {
			const box = await entry(page, one).boundingBox();
			expect(box?.height).toBeLessThan(200);
		}
		expect(await pageExcess(page)).toBe(0);
	});
});

for (const theme of ["light", "dark"] as const) {
	for (const view of ["list", "table", "plan"] as const) {
		test(`the ${view} view with long sessions is accessible in the ${theme} theme`, async ({
			page,
		}) => {
			await page.emulateMedia({ colorScheme: theme });
			await open(page, `?view=${view}`);
			await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
			const analyse = async () =>
				(
					await new AxeBuilder({ page })
						.withTags(["wcag2a", "wcag2aa", "best-practice"])
						.analyze()
				).violations;
			expect(await analyse()).toEqual([]);

			await opener(page, lounge).click();
			await expect(details(page)).toContainText("13:00 to Wed 21:00");
			expect(await analyse()).toEqual([]);
		});
	}
}
