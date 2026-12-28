import type { Locator, Page } from "@playwright/test";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import {
	DEBUG_URL,
	expect,
	fixClock,
	mockSessions,
	openApp,
	test,
} from "./support/app";

const NOW = "2026-12-27T12:05";
const HALLS = ["access", "distribute", "fork", "inspect", "modify"];
const TALK = "The big lobby hack? EU Digital Omnibus targeting GDPR";
const NEXT_IN_HALL = "BirdGPT: Wer trainiert hier eigentlich wen?";
const FURTHER_DOWN =
	"Securing Future Railway Radio – What we can learn from GSM-R";
const OUTSIDE_HALLS = "The Dream Machine";
const SHOW_BUTTON = /^Show \d+ sessions?$/;
const SAVE_WORD = /^Saved?$/;

const talk = sample.sessions.find((session) => session.title === TALK);

// What a first visitor sees at 12:05: sessions that have not ended, leaving out those held only in German.
const onOffer = sample.sessions.filter(
	(session) =>
		new Date(session.start).getTime() + session.minutes * 60_000 >
			Date.parse(`${NOW}+01:00`) &&
		(session.languages.length === 0 ||
			session.languages.some((code) => code !== "de")),
);

const inHalls = onOffer
	.filter((session) => HALLS.includes(session.room))
	.map((session) => session.title)
	.sort();

test.beforeEach(async ({ page }) => {
	await mockSessions(page, {});
});

async function start(page: Page, extra = ""): Promise<void> {
	await page.goto(`${DEBUG_URL}/?debug=sample&now=${NOW}${extra}`);
	await expect(
		page.getByRole("heading", { name: "Sessions", level: 1 }),
	).toBeVisible();
}

const main = (page: Page) => page.getByRole("main");
const rows = (page: Page) => main(page).getByRole("article");
const titles = (page: Page) => main(page).getByRole("heading", { level: 3 });
const savedTitles = (page: Page) =>
	main(page).getByRole("heading", { level: 4 });
const search = (page: Page) =>
	page.getByRole("search").getByRole("searchbox", { name: /^Search sessions/ });
const viewButton = (page: Page) =>
	page.getByRole("button", { name: "View", exact: true });
const viewChoice = (page: Page, name: string) =>
	page.getByRole("button", {
		name: new RegExp(`^${name}`),
		includeHidden: false,
	});
const savedToggle = (page: Page) =>
	page.getByRole("button", { name: "Show saved only" });
const filtersButton = (page: Page) =>
	page.getByRole("button", { name: "Filters", exact: true });
const filtersSheet = (page: Page) =>
	page.getByRole("dialog", { name: "Filters" });
const showButton = (page: Page) =>
	filtersSheet(page).getByRole("button", { name: SHOW_BUTTON });
const details = (page: Page) =>
	page.getByRole("dialog", { name: "Session details" });
const talkButton = (page: Page, title = TALK) =>
	main(page).getByRole("button", { name: title, exact: true });
const anywhere = (page: Page, title: string) =>
	page.getByRole("button", { name: title, exact: true });
const jumpBar = (page: Page) =>
	page.getByRole("navigation", { name: "Jump to a time" });

const scrollTop = (page: Page) =>
	main(page).evaluate((element) => element.scrollTop);

const historyLayer = (page: Page) =>
	page.evaluate(() => history.state?.sessions ?? null);

const historyLength = (page: Page) => page.evaluate(() => history.length);

const holdsFocus = (dialog: Locator) =>
	expect
		.poll(() =>
			dialog.evaluate(
				(element) =>
					element.matches(":modal") && element.contains(document.activeElement),
			),
		)
		.toBe(true);

async function chooseView(page: Page, name: string): Promise<void> {
	await viewButton(page).tap();
	await viewChoice(page, name).tap();
	await expect(viewButton(page)).toHaveAttribute("aria-expanded", "false");
}

async function scrollList(page: Page, top: number): Promise<void> {
	await main(page).evaluate((element, value) => {
		element.scrollTop = value;
	}, top);
	await expect.poll(() => scrollTop(page)).toBe(top);
}

async function expectShowCount(page: Page, count: number): Promise<void> {
	await expect(showButton(page)).toHaveText(
		count === 1 ? "Show 1 session" : `Show ${count} sessions`,
	);
}

test.describe("header", () => {
	test("switches the day from the day buttons", async ({ page }) => {
		await start(page);
		const days = page.getByRole("group", { name: "Day" }).getByRole("button");
		await expect(days).toHaveCount(sample.days.length);
		await expect(days.nth(0)).toHaveAttribute("aria-pressed", "true");
		await expect(talkButton(page)).toBeVisible();

		await days.nth(1).tap();
		await expect(days.nth(1)).toHaveAttribute("aria-pressed", "true");
		await expect(days.nth(0)).toHaveAttribute("aria-pressed", "false");
		await expect(rows(page)).toHaveCount(0);
		await expect(main(page)).toContainText(
			"The schedule has no sessions on Day 2.",
		);

		await main(page).getByRole("button", { name: "Go to Day 1" }).tap();
		await expect(days.nth(0)).toHaveAttribute("aria-pressed", "true");
		await expect(talkButton(page)).toBeVisible();
	});

	test("switches between light and dark", async ({ page }) => {
		await start(page, "&theme=light");
		const background = () =>
			main(page).evaluate(
				() => getComputedStyle(document.documentElement).backgroundColor,
			);
		const light = await background();
		const theme = page.getByRole("button", {
			name: "Switch between light and dark",
		});

		await theme.tap();
		await expect.poll(background).not.toBe(light);
		await theme.tap();
		await expect.poll(background).toBe(light);
	});

	test("counts saved sessions and shows only those", async ({ page }) => {
		await start(page);
		await expect(savedToggle(page)).toHaveAccessibleName(/\b0$/);
		const total = await rows(page).count();
		expect(total).toBeGreaterThan(1);

		await main(page)
			.getByRole("button", { name: `Save: ${TALK}` })
			.tap();
		await expect(savedToggle(page)).toHaveAccessibleName(/\b1$/);
		await expect(savedToggle(page)).toHaveAttribute("aria-pressed", "false");

		await savedToggle(page).tap();
		await expect(savedToggle(page)).toHaveAttribute("aria-pressed", "true");
		await expect(savedTitles(page)).toHaveText([TALK]);

		await savedToggle(page).tap();
		await expect(savedToggle(page)).toHaveAttribute("aria-pressed", "false");
		await expect(rows(page)).toHaveCount(total);
	});

	test("keeps focus on a star that is removed in Saved", async ({ page }) => {
		await start(page);
		const star = (title: string) =>
			main(page).getByRole("button", { name: `Save: ${title}` });
		await star(TALK).tap();
		await star(FURTHER_DOWN).tap();
		// The two run at the same time, so saving the second one brings up the sheet.
		await page.getByRole("button", { name: "Keep all" }).tap();
		await savedToggle(page).tap();
		await expect(savedTitles(page)).toHaveText([TALK, FURTHER_DOWN]);

		await star(TALK).press("Enter");
		await expect(star(TALK)).toHaveAttribute("aria-pressed", "false");
		await expect(star(TALK)).toBeFocused();
		await expect(savedTitles(page)).toHaveText([TALK, FURTHER_DOWN]);
		await expect(savedToggle(page)).toHaveAccessibleName(/\b1$/);
	});

	test("stays in place with the jump bar and bottom bar while the list scrolls", async ({
		page,
	}) => {
		await start(page);
		const parts = [
			page.getByRole("banner"),
			jumpBar(page),
			page.getByRole("search"),
		];
		const places = () =>
			Promise.all(parts.map(async (part) => (await part.boundingBox())?.y));
		const before = await places();

		await scrollList(page, 600);

		expect(await places()).toEqual(before);
		for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 });
	});
});

test.describe("view menu", () => {
	test("opens on a tap, marks the view and closes on a choice", async ({
		page,
	}) => {
		await start(page);
		await expect(viewButton(page)).toHaveAttribute("aria-expanded", "false");
		await expect(viewChoice(page, "Condensed")).toHaveCount(0);

		await viewButton(page).tap();
		await expect(viewButton(page)).toHaveAttribute("aria-expanded", "true");
		await expect(viewChoice(page, "List")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		await expect(viewChoice(page, "Condensed")).toHaveAttribute(
			"aria-pressed",
			"false",
		);
		await expect(viewChoice(page, "Fahrplan")).toHaveAttribute(
			"aria-pressed",
			"false",
		);

		await viewChoice(page, "Condensed").tap();
		await expect(viewButton(page)).toHaveAttribute("aria-expanded", "false");
		await expect(viewChoice(page, "Condensed")).toHaveCount(0);
		await expect(viewButton(page)).toBeFocused();
		await viewButton(page).tap();
		await expect(viewChoice(page, "Condensed")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
	});

	test("opens with Enter and closes with Escape", async ({ page }) => {
		await start(page);
		await viewButton(page).focus();
		await page.keyboard.press("Enter");
		await expect(viewChoice(page, "List")).toBeVisible();

		await page.keyboard.press("Escape");
		await expect(viewButton(page)).toHaveAttribute("aria-expanded", "false");
		await expect(viewChoice(page, "List")).toHaveCount(0);
		await expect(viewButton(page)).toBeFocused();
	});

	test("closes on a tap outside without opening what was tapped", async ({
		page,
	}) => {
		await start(page);
		await viewButton(page).tap();
		await expect(viewChoice(page, "List")).toBeVisible();

		const row = await talkButton(page).boundingBox();
		if (!row) throw new Error("no row to tap");
		await page.touchscreen.tap(row.x + 10, row.y + row.height / 2);

		await expect(viewButton(page)).toHaveAttribute("aria-expanded", "false");
		await expect(viewButton(page)).toBeFocused();
		await expect(details(page)).toHaveCount(0);
	});

	test("closes when focus leaves it", async ({ page }) => {
		await start(page);
		await viewButton(page).focus();
		await page.keyboard.press("Enter");
		await expect(viewChoice(page, "List")).toBeVisible();

		await search(page).focus();

		await expect(viewButton(page)).toHaveAttribute("aria-expanded", "false");
		await expect(viewChoice(page, "List")).toHaveCount(0);
	});

	test("remembers the chosen view for the next visit", async ({ page }) => {
		await start(page);
		await chooseView(page, "Fahrplan");
		await expect(rows(page)).toHaveCount(inHalls.length);

		await start(page);

		await viewButton(page).tap();
		await expect(viewChoice(page, "Fahrplan")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
	});
});

test.describe("List", () => {
	test("shows what is on now with room, time left and languages", async ({
		page,
	}) => {
		await start(page);
		await expect(
			main(page).getByRole("heading", { level: 2 }).first(),
		).toHaveText("On now");
		const row = rows(page).filter({ has: anywhere(page, TALK) });
		await expect(row).toContainText("fork");
		await expect(row).toContainText("1 h");
		await expect(row).toContainText("EN");
	});

	test("reveals the rest of what is on now and focuses the first of them", async ({
		page,
	}) => {
		await start(page);
		const more = main(page).getByRole("button", {
			name: /^Show \d+ more on now$/,
		});
		const hidden = Number((await more.innerText()).match(/\d+/)?.[0]);
		const onNow = main(page)
			.locator("section")
			.filter({ has: page.getByRole("heading", { name: "On now" }) })
			.getByRole("article");
		await expect(onNow).toHaveCount(3);

		await more.tap();

		await expect(onNow).toHaveCount(3 + hidden);
		await expect(more).toHaveCount(0);
		await expect(
			onNow.nth(3).getByRole("heading").getByRole("button"),
		).toBeFocused();
	});

	test("jumps to a time from the jump bar", async ({ page }) => {
		await start(page);
		const label = jumpBar(page).getByRole("button", { name: "13:00" });
		await expect(label).toHaveAttribute("aria-pressed", "false");

		await label.tap();

		await expect(label).toHaveAttribute("aria-pressed", "true");
		await expect(
			jumpBar(page).getByRole("button", { pressed: true }),
		).toHaveCount(1);
		await expect.poll(() => scrollTop(page)).toBeGreaterThan(0);
		const section = main(page)
			.locator("section")
			.filter({
				has: page.getByRole("heading", { name: "13:00", exact: true }),
			});
		await expect(section.getByRole("heading").first()).toBeInViewport();
		await expect(
			section.getByRole("article").first().getByRole("button").first(),
		).toBeFocused();
	});
});

test.describe("Condensed", () => {
	test("lists every session on offer in two lines and marks saved ones", async ({
		page,
	}) => {
		await start(page);
		await chooseView(page, "Condensed");
		await expect(rows(page)).toHaveCount(onOffer.length);
		const row = rows(page).filter({ has: anywhere(page, TALK) });
		await expect(row).toContainText("12:10");
		await expect(row).toContainText("fork");
		await expect(row).toContainText("1 h");
		await expect(row).not.toContainText("Saved");

		await talkButton(page).tap();
		await details(page).getByRole("button", { name: SAVE_WORD }).tap();
		await details(page).getByRole("button", { name: "All sessions" }).tap();

		await expect(row).toContainText("Saved");
		await expect(savedToggle(page)).toHaveAccessibleName(/\b1$/);
	});
});

test.describe("Fahrplan", () => {
	test("shows cards for the main halls only", async ({ page }) => {
		await start(page);
		await chooseView(page, "Fahrplan");
		await expect(talkButton(page)).toBeVisible();

		expect((await titles(page).allInnerTexts()).sort()).toEqual(inHalls);
		const card = rows(page).filter({ has: anywhere(page, TALK) });
		await expect(card).toContainText("12:10");
		await expect(card).toContainText("1 h");
		await expect(card).toContainText("fork");
		await expect(
			card.getByRole("button", { name: `Save: ${TALK}` }),
		).toBeVisible();
	});

	test("says why it is empty and leads to the list", async ({ page }) => {
		await start(page, "&view=plan");
		await search(page).fill(OUTSIDE_HALLS);

		await expect(main(page)).toContainText(
			"None of the sessions that match is in the main halls.",
		);
		await expect(rows(page)).toHaveCount(0);
		await filtersButton(page).tap();
		await expectShowCount(page, 0);
		await showButton(page).tap();

		await main(page).getByRole("button", { name: "Show the list" }).tap();

		await expect(titles(page)).toHaveText([OUTSIDE_HALLS]);
	});

	test("moves focus to the first session after Show the list", async ({
		page,
	}) => {
		await start(page, "&view=plan");
		await search(page).fill(OUTSIDE_HALLS);

		await main(page).getByRole("button", { name: "Show the list" }).tap();

		await expect(talkButton(page, OUTSIDE_HALLS)).toBeFocused();
	});
});

test.describe("bottom bar", () => {
	test("narrows the list as the visitor types", async ({ page }) => {
		await start(page);
		const total = await rows(page).count();

		await search(page).tap();
		await search(page).pressSequentially("lobby hack");
		await expect(titles(page)).toHaveText([TALK]);

		await search(page).fill("");
		await expect(rows(page)).toHaveCount(total);
	});

	test("sits at the bottom of the screen", async ({ page }) => {
		await start(page);
		const box = await page.getByRole("search").boundingBox();
		const height = page.viewportSize()?.height;

		expect(box && Math.round(box.y + box.height)).toBe(height);
	});
});

test.describe("filters sheet", () => {
	test("opens as a dialog that takes focus and holds the page still", async ({
		page,
	}) => {
		await start(page);
		await scrollList(page, 200);
		await filtersButton(page).tap();
		await expect(filtersSheet(page)).toBeVisible();
		await holdsFocus(filtersSheet(page));

		const onTop = (y: number) =>
			filtersSheet(page).evaluate(
				(dialog, at) => dialog.contains(document.elementFromPoint(195, at)),
				y,
			);
		expect(await onTop(30)).toBe(true);
		expect(await onTop(400)).toBe(true);

		await page.mouse.move(195, 400);
		await page.mouse.wheel(0, 3000);
		await showButton(page).tap();
		await page.mouse.move(195, 400);
		await page.mouse.wheel(0, 50);

		await expect.poll(() => scrollTop(page)).toBe(250);
	});

	for (const [control, close] of [
		["the main button", (page: Page) => showButton(page).tap()],
		["Escape", (page: Page) => page.keyboard.press("Escape")],
		["a tap on the backdrop", (page: Page) => page.touchscreen.tap(195, 20)],
	] as const) {
		test(`closes with ${control} and returns focus to Filters`, async ({
			page,
		}) => {
			await start(page);
			await filtersButton(page).tap();
			await expect(filtersSheet(page)).toBeVisible();

			await close(page);

			await expect(filtersSheet(page)).toHaveCount(0);
			await expect(filtersButton(page)).toBeFocused();
		});
	}

	test("stays open when a press inside is released on the backdrop", async ({
		page,
	}) => {
		await start(page);
		await filtersButton(page).tap();
		const heading = await filtersSheet(page)
			.getByRole("heading", { name: "Filters" })
			.boundingBox();
		if (!heading) throw new Error("no heading to press on");

		await page.mouse.move(heading.x + 10, heading.y + 10);
		await page.mouse.down();
		await page.mouse.move(195, 20);
		await page.mouse.up();

		await expect.poll(() => historyLayer(page)).toBe("filters");
		await expect(filtersSheet(page)).toBeVisible();
	});

	test("counts what the List will show and resets", async ({ page }) => {
		await start(page);
		await filtersButton(page).tap();
		await expectShowCount(page, onOffer.length);
		const reset = filtersSheet(page).getByRole("button", {
			name: "Reset filters",
		});
		await expect(reset).toHaveCount(0);

		const german = filtersSheet(page)
			.getByRole("group", { name: "Language" })
			.getByRole("checkbox", { name: "German" });
		await german.tap();
		await expect(showButton(page)).not.toHaveText(
			`Show ${onOffer.length} sessions`,
		);
		const widened = Number((await showButton(page).innerText()).match(/\d+/));
		expect(widened).toBeGreaterThan(onOffer.length);
		await showButton(page).tap();
		await main(page)
			.getByRole("button", { name: /more on now$/ })
			.tap();
		await expect(rows(page)).toHaveCount(widened);

		await filtersButton(page).tap();
		await reset.tap();
		await expectShowCount(page, onOffer.length);
		await expect(german).not.toBeChecked();
		await expect(
			filtersSheet(page).getByRole("heading", { name: "Filters" }),
		).toBeFocused();
	});

	test("counts finished sessions once they are shown", async ({ page }) => {
		await start(page, "&view=table");
		await filtersButton(page).tap();
		await expectShowCount(page, onOffer.length);

		await filtersSheet(page)
			.getByRole("checkbox", { name: "Show finished sessions" })
			.tap();
		await expect(showButton(page)).not.toHaveText(
			`Show ${onOffer.length} sessions`,
		);
		const all = Number((await showButton(page).innerText()).match(/\d+/));
		expect(all).toBeGreaterThan(onOffer.length);
		await showButton(page).tap();

		await expect(rows(page)).toHaveCount(all);
	});

	test("counts the cards in the Fahrplan", async ({ page }) => {
		await start(page, "&view=plan");
		await filtersButton(page).tap();
		await expectShowCount(page, inHalls.length);

		await showButton(page).tap();

		await expect(rows(page)).toHaveCount(inHalls.length);
	});

	test("closes when the window grows to desktop width", async ({ page }) => {
		await start(page);
		await filtersButton(page).tap();
		await expect(filtersSheet(page)).toBeVisible();

		await page.setViewportSize({ width: 1200, height: 780 });
		await expect.poll(() => historyLayer(page)).toBeNull();
		await page.setViewportSize({ width: 390, height: 844 });

		await expect(filtersButton(page)).toBeVisible();
		await expect(filtersSheet(page)).toHaveCount(0);
	});
});

test.describe("details screen", () => {
	test("shows the session with a link to the hub", async ({ page }) => {
		await start(page);
		await talkButton(page).tap();

		const screen = details(page);
		await expect(
			screen.getByRole("heading", { name: TALK, level: 2 }),
		).toBeVisible();
		await expect(screen).toContainText("12:10 to 13:10");
		await expect(screen).toContainText("fork");
		await expect(screen).toContainText("English");
		await expect(
			screen.getByRole("link", { name: `Open on the hub: ${TALK}` }),
		).toHaveAttribute("href", talk?.url ?? "");
		await holdsFocus(screen);
		const box = await screen.boundingBox();
		expect(box).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
	});

	for (const [control, close] of [
		[
			"All sessions",
			(page: Page) =>
				details(page).getByRole("button", { name: "All sessions" }).tap(),
		],
		["Escape", (page: Page) => page.keyboard.press("Escape")],
	] as const) {
		test(`closes with ${control}, keeps the list in place and returns focus`, async ({
			page,
		}) => {
			await start(page, "&view=table");
			await talkButton(page, FURTHER_DOWN).scrollIntoViewIfNeeded();
			await scrollList(page, (await scrollTop(page)) + 100);
			const before = await scrollTop(page);
			await talkButton(page, FURTHER_DOWN).tap();
			await expect(details(page)).toBeVisible();
			await page.mouse.move(195, 400);
			await page.mouse.wheel(0, 300);

			await close(page);

			await expect(details(page)).toHaveCount(0);
			await expect(talkButton(page, FURTHER_DOWN)).toBeFocused();
			expect(await scrollTop(page)).toBe(before);
		});
	}

	for (const view of ["list", "plan"]) {
		test(`opens from the ${view} view and returns focus there`, async ({
			page,
		}) => {
			await start(page, `&view=${view}`);
			await talkButton(page).tap();
			await expect(
				details(page).getByRole("heading", { name: TALK, level: 2 }),
			).toBeVisible();

			await details(page).getByRole("button", { name: "All sessions" }).tap();

			await expect(details(page)).toHaveCount(0);
			await expect(talkButton(page)).toBeFocused();
		});
	}

	test("saves the session for the list behind", async ({ page }) => {
		await start(page);
		await talkButton(page).tap();
		const save = details(page).getByRole("button", { name: SAVE_WORD });
		await expect(save).toHaveText("Save");
		await expect(save).not.toHaveAttribute("aria-pressed");

		await save.tap();
		await expect(save).toHaveText("Saved");
		await details(page).getByRole("button", { name: "All sessions" }).tap();

		await expect(savedToggle(page)).toHaveAccessibleName(/\b1$/);
		await expect(
			rows(page)
				.filter({ has: anywhere(page, TALK) })
				.getByRole("button", { name: `Save: ${TALK}` }),
		).toHaveAttribute("aria-pressed", "true");
	});
});

test.describe("Back", () => {
	test("closes the filters, which added one history entry", async ({
		page,
	}) => {
		await start(page);
		const length = await historyLength(page);

		await filtersButton(page).tap();
		await expect(filtersSheet(page)).toBeVisible();
		await expect.poll(() => historyLength(page)).toBe(length + 1);
		await page.goBack();

		await expect(filtersSheet(page)).toHaveCount(0);
		await expect.poll(() => historyLayer(page)).toBeNull();
		await expect(talkButton(page)).toBeVisible();
	});

	test("closes a session after moving on to the next one in the room", async ({
		page,
	}) => {
		await start(page);
		const length = await historyLength(page);
		await talkButton(page).tap();
		await expect.poll(() => historyLength(page)).toBe(length + 1);

		await details(page)
			.getByRole("button", { name: NEXT_IN_HALL })
			.first()
			.tap();
		await expect(
			details(page).getByRole("heading", { level: 2 }),
		).toContainText(NEXT_IN_HALL);
		expect(await historyLength(page)).toBe(length + 1);
		await page.goBack();

		await expect(details(page)).toHaveCount(0);
		await expect.poll(() => historyLayer(page)).toBeNull();
		await expect(talkButton(page)).toBeVisible();
	});

	test("closes the Fields panel and leaves the filters open", async ({
		page,
	}) => {
		await start(page);
		await filtersButton(page).tap();
		const edit = filtersSheet(page).getByRole("button", {
			name: "Edit filters",
		});
		await expect(edit).toHaveAttribute("aria-expanded", "false");
		await edit.tap();
		const fields = page.getByRole("dialog", { name: "Fields" });
		await expect(fields).toBeVisible();
		await holdsFocus(fields);

		await page.goBack();

		await expect(fields).toHaveCount(0);
		await expect(filtersSheet(page)).toBeVisible();
		await expect.poll(() => historyLayer(page)).toBe("filters");
		await expect(edit).toBeFocused();
		await page.goBack();
		await expect(filtersSheet(page)).toHaveCount(0);
	});

	test("closes the list of skipped entries and leaves the filters open", async ({
		page,
	}) => {
		await page.goto(`${DEBUG_URL}/?debug=partial`);
		await filtersButton(page).tap();
		await filtersSheet(page)
			.getByRole("button", { name: "3 could not be read" })
			.tap();
		const skipped = page.getByRole("dialog", {
			name: "Sessions that could not be read",
		});
		await expect(skipped).toBeVisible();

		await page.goBack();

		await expect(skipped).toHaveCount(0);
		await expect(filtersSheet(page)).toBeVisible();
		await expect.poll(() => historyLayer(page)).toBe("filters");
		await page.goBack();
		await expect(filtersSheet(page)).toHaveCount(0);
	});

	test("brings the filters back after a reload", async ({ page }) => {
		await start(page);
		await filtersButton(page).tap();
		await expect.poll(() => historyLayer(page)).toBe("filters");

		await page.reload();

		await expect(filtersSheet(page)).toBeVisible();
		await page.goBack();
		await expect(filtersSheet(page)).toHaveCount(0);
		await expect(filtersButton(page)).toBeFocused();
	});

	test("brings the session back after a reload", async ({ page }) => {
		await start(page);
		await talkButton(page).tap();
		await expect
			.poll(() => new URL(page.url()).searchParams.get("s"))
			.toBe(talk?.id ?? "");

		await page.reload();

		await expect(
			details(page).getByRole("heading", { name: TALK }),
		).toBeVisible();
		await page.goBack();
		await expect(details(page)).toHaveCount(0);
		await expect(talkButton(page)).toBeFocused();
	});
});

test.describe("a tap", () => {
	test.skip(
		({ browserName }) => browserName !== "chromium",
		"only Chromium shows its tap highlight and takes a held touch here",
	);
	test.use({ isMobile: true });

	const ringed = (page: Page) =>
		page.evaluate(
			() =>
				[...document.querySelectorAll("*")].filter((element) =>
					[null, "::after"].some(
						(part) => getComputedStyle(element, part).outlineStyle !== "none",
					),
				).length,
		);

	const tapColours = (scope: Locator) =>
		scope
			.locator("a, button, input, label, summary")
			.evaluateAll((controls) => [
				...new Set(
					controls.map((control) =>
						getComputedStyle(control).getPropertyValue(
							"-webkit-tap-highlight-color",
						),
					),
				),
			]);

	// The browser turns the mouse into a finger, which stays down until the returned function lifts it, however slow the machine is.
	const putFingerOn = async (control: Locator) => {
		await control.scrollIntoViewIfNeeded();
		const box = await control.boundingBox();
		if (box === null) throw new Error("The control has no box");
		const session = await control
			.page()
			.context()
			.newCDPSession(control.page());
		await session.send("Emulation.setEmitTouchEventsForMouse", {
			enabled: true,
			configuration: "mobile",
		});
		const send = (type: "mousePressed" | "mouseReleased") => {
			// The browser does not answer after a long press, so nothing may wait for it.
			session
				.send("Input.dispatchMouseEvent", {
					type,
					x: box.x + box.width / 2,
					y: box.y + box.height / 2,
					button: "left",
					clickCount: 1,
				})
				.catch(() => {});
		};
		send("mousePressed");
		return () => send("mouseReleased");
	};

	test("leaves no highlight of the browser on the next screen", async ({
		page,
	}) => {
		await start(page);
		const none = ["rgba(0, 0, 0, 0)"];
		expect(await tapColours(page.locator("body"))).toEqual(none);

		await filtersButton(page).tap();
		expect(await tapColours(filtersSheet(page))).toEqual(none);
		await showButton(page).tap();

		await talkButton(page).tap();
		expect(await tapColours(details(page))).toEqual(none);
	});

	test("draws no focus ring, and a key press does", async ({ page }) => {
		await start(page);
		const next = details(page)
			.getByRole("button", { name: NEXT_IN_HALL })
			.first();
		const title = details(page).getByRole("heading", { level: 2 });

		await talkButton(page).tap();
		await holdsFocus(details(page));
		expect(await ringed(page)).toBe(0);
		await next.tap();
		await expect(title).toBeFocused();
		expect(await ringed(page)).toBe(0);
		await details(page).getByRole("button", { name: "All sessions" }).tap();
		await expect(talkButton(page)).toBeFocused();
		expect(await ringed(page)).toBe(0);

		await page.keyboard.press("Enter");
		await next.press("Enter");
		await expect(title).toBeFocused();
		await expect(title).toHaveCSS("outline-style", "solid");
	});

	const FILL = "rgb(235, 243, 227)";
	const NO_FILL = "rgba(0, 0, 0, 0)";
	const talkCard = (page: Page) =>
		rows(page).filter({ has: anywhere(page, TALK) });

	test("fills the card while the finger is down", async ({ page }) => {
		await start(page, "&theme=light");
		const card = talkCard(page);
		await expect(card).toHaveCSS("background-color", NO_FILL);
		const lift = await putFingerOn(talkButton(page));
		await expect(card).toHaveCSS("background-color", FILL);
		lift();
		await expect(card).toHaveCSS("background-color", NO_FILL);
	});

	test("does not fill the card while the finger is on its star", async ({
		page,
	}) => {
		await start(page, "&theme=light");
		const card = talkCard(page);
		const pressedStar = card.locator(".star-button:active");
		const lift = await putFingerOn(
			card.getByRole("button", { name: `Save: ${TALK}` }),
		);
		await expect(pressedStar).toBeVisible();
		await expect(card).toHaveCSS("background-color", NO_FILL);
		lift();
		await expect(pressedStar).toHaveCount(0);
	});

	test("fills a time of the jump bar while the finger is down", async ({
		page,
	}) => {
		await start(page, "&theme=light");
		const time = jumpBar(page).getByRole("button", { name: "13:00" });
		await expect(time).toHaveCSS("background-color", NO_FILL);
		const lift = await putFingerOn(time);
		await expect(time).toHaveCSS("background-color", FILL);
		lift();
		await expect(time).toHaveCSS("background-color", NO_FILL);
	});

	const GREEN = "rgb(117, 181, 75)";

	test("fills the solid buttons while the finger is down", async ({ page }) => {
		await start(page, "&theme=light");
		await filtersButton(page).tap();
		const show = showButton(page);
		await expect(show).toHaveCSS("background-color", GREEN);
		const liftFromShow = await putFingerOn(show);
		await expect(show).toHaveCSS("background-color", FILL);
		liftFromShow();
		await expect(filtersSheet(page)).toHaveCount(0);
		await filtersButton(page).tap();
		await expect(show).toHaveCSS("background-color", GREEN);
		await show.tap();

		await talkButton(page).tap();
		const hub = details(page).getByRole("link", { name: /^Open on the hub/ });
		await expect(hub).toHaveCSS("background-color", "rgb(3, 18, 2)");
		// The tap must not open the hub itself.
		await hub.evaluate((link) =>
			link.addEventListener("click", (event) => event.preventDefault()),
		);
		const liftFromHub = await putFingerOn(hub);
		await expect(hub).toHaveCSS("background-color", "rgba(3, 18, 2, 0.1)");
		liftFromHub();
		await expect(hub).toHaveCSS("background-color", "rgb(3, 18, 2)");
	});

	test("fills Try again while the finger is down, but not while it works", async ({
		page,
	}) => {
		await page.route("**/api/sessions", () => {});
		await page.goto(`${DEBUG_URL}/?debug=failed&theme=light`);
		const again = page.getByRole("button", { name: "Try again" });
		await expect(again).toHaveCSS("background-color", GREEN);
		const lift = await putFingerOn(again);
		await expect(again).toHaveCSS("background-color", FILL);
		lift();

		const working = page.getByRole("button", { name: "Loading sessions" });
		await expect(working).toHaveCSS("background-color", GREEN);
		const liftAgain = await putFingerOn(working);
		await expect(working.and(page.locator(":active"))).toBeVisible();
		await expect(working).toHaveCSS("background-color", GREEN);
		liftAgain();
		await expect(page.locator("button:active")).toHaveCount(0);
	});
});

test.describe("a session found with the search", () => {
	const at = (time: string) => `2026-12-27T${time}:00+01:00`;
	// The first one stands alone in its group.
	const workshops = (start: string, minutes: number) =>
		sample.sessions.slice(0, 1).flatMap((session) =>
			Array.from({ length: 40 }, (_, index) => ({
				...session,
				id: `workshop-${index}`,
				title: `Workshop ${index}`,
				languages: ["en"],
				start: index === 0 ? start : at("13:00"),
				minutes: index === 0 ? minutes : 30,
			})),
		);
	const CHANGES = [
		{ name: "it ends", minutes: 6, after: workshops(at("12:00"), 6) },
		{
			name: "new data moves it",
			minutes: 60,
			after: workshops(at("18:00"), 60),
		},
	];

	for (const { name, minutes, after } of CHANGES) {
		for (const opened of [false, true]) {
			test(`does not move the list when ${name}${opened ? ", after a look at its details" : ""}`, async ({
				page,
			}) => {
				await page.unroute("**/api/sessions");
				await mockSessions(page, {
					...sample,
					sessions: workshops(at("12:00"), minutes),
				});
				await fixClock(page, at("12:05"));
				await openApp(page);
				await search(page).tap();
				await page.keyboard.type("workshop");
				await page.keyboard.press("Enter");
				const first = page.locator('[data-session="workshop-0"]');
				await expect(first).toBeFocused();
				if (opened) {
					await first.tap();
					await expect(details(page)).toBeVisible();
					await page.goBack();
					await expect(details(page)).toBeHidden();
					await expect(first).toBeFocused();
				}
				// The app takes a list that moved just now for one that is being scrolled.
				await page.waitForTimeout(300);
				const group = await first.evaluate(
					(one) => one.closest("section")?.clientHeight ?? 0,
				);
				const second = page.locator('[data-session="workshop-1"]');
				const place = async () => (await second.boundingBox())?.y ?? Infinity;
				const before = await place();

				await mockSessions(page, { ...sample, sessions: after });
				await fixClock(page, at("12:07"));
				await page.evaluate(() =>
					document.dispatchEvent(new Event("visibilitychange")),
				);

				await expect(
					main(page)
						.locator("section")
						.last()
						.locator('[data-session="workshop-0"]'),
				).toHaveCount(1);
				await expect(first).toBeFocused();
				const moved = Math.abs((await place()) - before);
				// The content closes up by the group that goes away.
				expect(moved).toBeLessThanOrEqual(group + 1);
				expect(await scrollTop(page)).toBe(0);
			});
		}
	}
});
