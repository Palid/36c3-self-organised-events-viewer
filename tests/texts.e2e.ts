import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import type { Payload, WireSession } from "../src/core/types";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import {
	expect,
	fixClock,
	mockSessions,
	NOON,
	openApp,
	test,
} from "./support/app";

const real = sample as Payload;

const SUMMARY = "More about this session";
const ABSTRACT =
	"How a village built its own radio network from old parts, and what the neighbours made of it in the end.";
const DESCRIPTION = `${"We walk through the masts, the cables and the first call. ".repeat(12)}\nAt the end a zeppelin carries the antenna.`;

const session = (
	id: string,
	title: string,
	from: string,
	texts: Pick<WireSession, "abstract" | "description">,
): WireSession => ({
	id,
	title,
	start: `2026-12-27T${from}:00+01:00`,
	minutes: 40,
	day: 1,
	room: "access",
	type: "official",
	languages: ["en"],
	speakers: [],
	recorded: null,
	interpretations: [],
	format: "Talk",
	url: `https://events.ccc.de/congress/2026/hub/en/event/${id}/`,
	...texts,
});

const both = session("both", "A village radio", "12:10", {
	abstract: ABSTRACT,
	description: DESCRIPTION,
});
const swapped = session("swapped", "The same the other way round", "13:00", {
	abstract: DESCRIPTION,
	description: ABSTRACT,
});
const single = session("single", "One text only", "14:00", {
	description: DESCRIPTION,
});
const link = session("link", "Music at night", "15:00", {
	abstract: "She plays slow records from three decades. ".repeat(4).trim(),
	description: "https://example.org/slow-records",
});

const isPhone = (page: Page): boolean =>
	(page.viewportSize()?.width ?? 0) < 1080;

async function start(page: Page, search = ""): Promise<void> {
	await fixClock(page, NOON);
	await mockSessions(page, {
		...real,
		skipped: [],
		sessions: [both, swapped, single, link],
	});
	await openApp(page, search);
}

const details = (page: Page): Locator =>
	page.getByRole(isPhone(page) ? "dialog" : "complementary", {
		name: "Session details",
	});

const opener = (page: Page, { title }: WireSession): Locator =>
	page.getByRole("main").getByRole("button", { name: title, exact: true });

async function open(page: Page, one: WireSession): Promise<void> {
	await opener(page, one).click();
	const title = details(page).getByRole("heading", {
		level: 2,
		name: one.title,
	});
	await expect(title).toBeVisible();
	// Beside the list the title takes the focus a frame later, which would undo a focus set by the test.
	if (!isPhone(page)) await expect(title).toBeFocused();
}

const box = (page: Page): Locator => details(page).getByRole("group");
const summary = (page: Page): Locator => details(page).getByText(SUMMARY);
const hidden = (page: Page): Locator =>
	details(page).getByText("At the end a zeppelin carries the antenna.");
const content = (page: Page): Locator =>
	details(page).locator(".disclosure__content");

async function expectClosed(page: Page): Promise<void> {
	await expect(box(page)).not.toHaveAttribute("open");
	await expect(box(page)).not.toHaveAttribute("data-moving");
	await expect(hidden(page)).toBeHidden();
}

async function expectOpen(page: Page): Promise<void> {
	await expect(box(page)).toHaveAttribute("open");
	await expect(box(page)).not.toHaveAttribute("data-moving");
	await expect(hidden(page)).toBeVisible();
	await expect(content(page)).toHaveCSS("opacity", "1");
}

test("one text is shown without a disclosure", async ({ page }) => {
	await start(page);
	await open(page, single);

	await expect(hidden(page)).toBeVisible();
	await expect(box(page)).toHaveCount(0);
});

test("a link and a longer text are both shown, the link first", async ({
	page,
}) => {
	await start(page);
	await open(page, link);

	await expect(details(page).locator(".details-body__description")).toHaveText([
		link.description ?? "",
		link.abstract ?? "",
	]);
	await expect(box(page)).toHaveCount(0);
});

for (const one of [both, swapped]) {
	test(`the shorter text is shown and the longer one opens: ${one.title}`, async ({
		page,
	}) => {
		await start(page);
		await open(page, one);

		await expect(details(page).getByText(ABSTRACT)).toBeVisible();
		await expectClosed(page);

		await summary(page).click();
		await expectOpen(page);
		await expect(details(page).getByText(ABSTRACT)).toBeVisible();

		await summary(page).click();
		await expectClosed(page);
	});
}

test("the disclosure works with the keyboard", async ({ page }) => {
	await start(page);
	await open(page, both);
	const control = box(page).locator("summary");

	await control.focus();
	await page.keyboard.press("Enter");
	await expectOpen(page);
	await expect(control).toBeFocused();

	await page.keyboard.press("Space");
	await expectClosed(page);
	await expect(control).toBeFocused();
});

test("the row spans the details and is easy to hit", async ({ page }) => {
	await start(page);
	await open(page, both);

	const row = await box(page).locator("summary").boundingBox();
	const body = await details(page).locator(".details-body").boundingBox();
	expect(row?.height).toBeGreaterThanOrEqual(44);
	expect(row?.width).toBe(body?.width);
});

test("another session starts with the disclosure closed", async ({ page }) => {
	await start(page);
	await open(page, both);
	await summary(page).click();
	await expectOpen(page);

	await details(page)
		.getByRole("button", { name: new RegExp(`${swapped.title}$`) })
		.click();
	await expect(
		details(page).getByRole("heading", { level: 2, name: swapped.title }),
	).toBeVisible();
	await expectClosed(page);
});

test("the text eases open and closed", async ({ page }) => {
	await start(page);
	await open(page, both);

	const press = () =>
		box(page).evaluate((element: HTMLDetailsElement) => {
			const inner = element.querySelector(".disclosure__content");
			element.querySelector("summary")?.click();
			const [animation] = inner?.getAnimations() ?? [];
			return {
				open: element.open,
				duration: animation?.effect?.getTiming().duration,
				height: inner?.getBoundingClientRect().height,
			};
		});

	expect(await press()).toEqual({ open: true, duration: 200, height: 0 });
	await expectOpen(page);
	const full = (await content(page).boundingBox())?.height;

	expect(await press()).toEqual({ open: true, duration: 200, height: full });
	await expectClosed(page);
});

test("a second click during the animation turns it round", async ({ page }) => {
	await start(page);
	await open(page, both);

	const pressTwice = () =>
		box(page).evaluate((element: HTMLDetailsElement) => {
			const control = element.querySelector("summary");
			control?.click();
			control?.click();
			return element.querySelector(".disclosure__content")?.getAnimations()
				.length;
		});

	expect(await pressTwice()).toBe(1);
	await expectClosed(page);

	await summary(page).click();
	await expectOpen(page);
	expect(await pressTwice()).toBe(1);
	await expectOpen(page);
});

test("nothing moves with reduced motion", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await start(page);
	await open(page, both);

	for (const open of [true, false]) {
		const after = await box(page).evaluate((element: HTMLDetailsElement) => {
			element.querySelector("summary")?.click();
			return {
				open: element.open,
				animations: element.getAnimations({ subtree: true }).length,
			};
		});
		expect(after).toEqual({ open, animations: 0 });
		await (open ? expectOpen(page) : expectClosed(page));
	}
});

test("the list shows the shorter text", async ({ page }) => {
	test.skip(isPhone(page), "the phone's cards have no description");
	await start(page);
	const main = page.getByRole("main");

	await expect(main.getByText(ABSTRACT)).toHaveCount(2);
});

test("the table shows the shorter text", async ({ page }) => {
	test.skip(isPhone(page), "the phone's table has no description");
	await page.setViewportSize({ width: 1440, height: 1000 });
	await start(page, "?view=table");

	await expect(
		page.getByRole("cell", { name: ABSTRACT, exact: true }),
	).toHaveCount(2);
});

test("search finds a word that is only in the tucked-away text", async ({
	page,
}) => {
	await start(page);
	await page.getByRole("searchbox").first().fill("zeppelin village");

	await expect(opener(page, both)).toBeVisible();
	await expect(opener(page, swapped)).toBeVisible();
	await expect(opener(page, single)).toHaveCount(0);
	await expect(opener(page, link)).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
	test(`axe finds nothing in the ${theme} theme`, async ({ page }) => {
		await page.emulateMedia({ colorScheme: theme });
		await start(page);
		await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
		await open(page, both);

		const findings = async () =>
			(await new AxeBuilder({ page }).analyze()).violations.map(
				({ id, nodes }) => [id, ...nodes.map(({ target }) => target)],
			);
		await expectClosed(page);
		expect(await findings()).toEqual([]);
		await summary(page).click();
		await expectOpen(page);
		expect(await findings()).toEqual([]);
	});
}
