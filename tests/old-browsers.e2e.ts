import type { Page } from "@playwright/test";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import {
	expect,
	fixClock,
	mockSessions,
	NOON,
	openApp,
	test,
} from "./support/app";

// The oldest supported browsers are Safari 16.4, Chrome and Edge 111, and Firefox 115.
// This suite takes away the built-ins that at least one of them lacks. A browser cannot forget CSS, so of the styles it covers only what it can bring back: the layout containment of size containers.
const NEWER: Record<string, string[]> = {
	"": [
		"AsyncDisposableStack",
		"CloseWatcher",
		"DisposableStack",
		"Float16Array",
		"Iterator",
		"SuppressedError",
		"Temporal",
		"navigation",
		"requestIdleCallback",
		"scheduler",
	],
	Array: ["fromAsync"],
	"ArrayBuffer.prototype": ["resize", "transfer", "transferToFixedLength"],
	AbortSignal: ["any"],
	"Document.prototype": ["startViewTransition"],
	"Element.prototype": ["checkVisibility", "moveBefore"],
	Error: ["isError"],
	"HTMLElement.prototype": ["hidePopover", "showPopover", "togglePopover"],
	Intl: ["DurationFormat", "Segmenter"],
	"Iterator.prototype": [
		"drop",
		"every",
		"filter",
		"find",
		"flatMap",
		"forEach",
		"map",
		"reduce",
		"some",
		"take",
		"toArray",
	],
	JSON: ["isRawJSON", "rawJSON"],
	Map: ["groupBy"],
	"Map.prototype": ["getOrInsert", "getOrInsertComputed"],
	Math: ["f16round", "sumPrecise"],
	Object: ["groupBy"],
	Promise: ["try", "withResolvers"],
	ReadableStream: ["from"],
	"ReadableStream.prototype": ["values"],
	RegExp: ["escape"],
	"Response.prototype": ["bytes"],
	"Set.prototype": [
		"difference",
		"intersection",
		"isDisjointFrom",
		"isSubsetOf",
		"isSupersetOf",
		"symmetricDifference",
		"union",
	],
	"String.prototype": ["isWellFormed", "toWellFormed"],
	URL: ["canParse", "parse"],
	Uint8Array: ["fromBase64", "fromHex"],
	"WeakMap.prototype": ["getOrInsert", "getOrInsertComputed"],
};

const TALK = "The big lobby hack? EU Digital Omnibus targeting GDPR";
const FOLDED = "The Dream Machine";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1080;
const main = (page: Page) => page.getByRole("main");
// The Table names the button after its action, the other views after the session.
const opener = (page: Page, title: string) =>
	main(page)
		.getByRole("button", { name: title, exact: true })
		.or(
			main(page).getByRole("button", {
				name: `Details: ${title}`,
				exact: true,
			}),
		);
const details = (page: Page) =>
	page.getByRole(isPhone(page) ? "dialog" : "complementary", {
		name: "Session details",
	});

async function chooseView(page: Page, name: string): Promise<void> {
	if (isPhone(page)) {
		await page.getByRole("button", { name: "View", exact: true }).click();
	}
	await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
}

test.describe("without the built-ins that the oldest supported browsers lack", () => {
	test.beforeEach(async ({ page }) => {
		await page.addInitScript((newer) => {
			const owners = Object.entries(newer).map(([path, names]) => {
				const steps = path.split(".").filter(Boolean);
				const owner = steps.reduce<unknown>(
					(value, step) => value && Reflect.get(Object(value), step),
					window,
				);
				return { path, names, owner };
			});
			// Every owner is looked up first, because Iterator itself goes too.
			for (const { path, names, owner } of owners) {
				for (const name of names) {
					if (!owner || !Reflect.has(Object(owner), name)) continue;
					Reflect.deleteProperty(Object(owner), name);
					if (Reflect.has(Object(owner), name)) {
						console.error(`${path} still has ${name}`);
					}
				}
			}
		}, NEWER);
		await fixClock(page, NOON);
		await mockSessions(page, sample);
		await openApp(page);
	});

	test("shows the sessions", async ({ page }) => {
		await expect(opener(page, TALK)).toBeVisible();
		await expect(
			main(page).getByRole("heading", { level: 2, name: "On now" }),
		).toBeVisible();
		expect(
			await page.evaluate(() => [
				"groupBy" in Map,
				"union" in Set.prototype,
				"Iterator" in window,
				"map" in new Map().values(),
			]),
		).toEqual([false, false, false, false]);
	});

	test("finds a session by its text", async ({ page }) => {
		await expect(opener(page, FOLDED)).toHaveCount(0);
		await page
			.getByRole("searchbox", { name: /^Search sessions/ })
			.fill("dream machine");
		await expect(opener(page, FOLDED)).toBeVisible();
		await expect(opener(page, TALK)).toHaveCount(0);
	});

	test("opens and closes a session", async ({ page }) => {
		// On desktop the List always shows a session, so only the other views can close one.
		if (!isPhone(page)) await chooseView(page, "Table");
		await opener(page, TALK).click();
		await expect(
			details(page).getByRole("heading", { level: 2, name: TALK }),
		).toBeVisible();
		await details(page)
			.getByRole("button", {
				name: isPhone(page) ? "All sessions" : "Close details",
			})
			.click();
		await expect(details(page)).toHaveCount(0);
		await expect(opener(page, TALK)).toBeVisible();
	});

	test("draws each of the three views", async ({ page }) => {
		const views = {
			table: isPhone(page) ? "Condensed" : "Table",
			plan: "Fahrplan",
			list: "List",
		};
		for (const [view, name] of Object.entries(views)) {
			await chooseView(page, name);
			await expect(page).toHaveURL(new RegExp(`view=${view}`));
			await expect(opener(page, TALK)).toBeVisible();
		}
	});
});

test.describe("with layout containment on every size container", () => {
	async function openContained(
		page: Page,
		search: string,
		saved = sample.sessions,
	): Promise<void> {
		await page.addInitScript(
			(value) => localStorage.setItem("sessions-settings", value),
			JSON.stringify({
				version: 1,
				saved: saved.map(({ id }) => id),
			}),
		);
		await fixClock(page, NOON);
		await mockSessions(page, sample);
		await openApp(page, search);
		await expect(opener(page, TALK)).toBeVisible();
		const containers = await page.evaluate(() => {
			let found = 0;
			for (const sheet of document.styleSheets) {
				for (const rule of [...sheet.cssRules]) {
					if (!(rule instanceof CSSStyleRule)) continue;
					if (!rule.style.containerType) continue;
					sheet.insertRule(
						`${rule.selectorText} { contain: layout; }`,
						sheet.cssRules.length,
					);
					found++;
				}
			}
			return found;
		});
		expect(containers).toBeGreaterThan(0);
	}

	const talkRow = (page: Page) =>
		main(page).getByRole("article").filter({ hasText: TALK });
	const openTalk = (page: Page) =>
		details(page).getByRole("heading", { level: 2, name: TALK });

	test("the star and the block of the Fahrplan grid both take clicks", async ({
		page,
	}) => {
		test.skip(isPhone(page), "the phone has cards");
		await openContained(page, "?view=plan", []);
		const star = talkRow(page).getByRole("button", { name: `Save: ${TALK}` });
		await star.click();
		await expect(star).toHaveAttribute("aria-pressed", "true");
		await expect(details(page)).toHaveCount(0);

		await talkRow(page).click();
		await expect(openTalk(page)).toBeVisible();
	});

	test("a click on the line under a title in the List opens the session", async ({
		page,
	}) => {
		test.skip(isPhone(page), "the phone has its own rows");
		await openContained(page, "");
		await expect(openTalk(page)).toHaveCount(0);
		const line = talkRow(page).locator(".list-view__line");
		await expect(line.locator(".overlap-mark")).toBeVisible();
		await line.click({ force: true });
		await expect(openTalk(page)).toBeVisible();
	});

	test("the line under a title in the List has the tooltip of its row", async ({
		page,
	}) => {
		test.skip(isPhone(page), "the phone has no tooltips");
		await openContained(page, "");
		await talkRow(page).locator(".list-view__line").hover({ force: true });
		const tooltip = await page.evaluate(
			() =>
				[...document.querySelectorAll(":hover")]
					.at(-1)
					?.closest("[title]")
					?.getAttribute("title") ?? "",
		);
		expect(tooltip).toMatch(/^Overlaps with \d+ saved sessions$/);
	});

	for (const [view, line] of [
		["list", ".phone-list__meta"],
		["table", ".phone-condensed__meta"],
		["plan", ".phone-plan__meta"],
	] as const) {
		test(`a tap on ${line} opens the session`, async ({ page }) => {
			test.skip(!isPhone(page), "the desktop has its own rows");
			await openContained(page, `?view=${view}`);
			const target = talkRow(page).locator(line);
			await expect(target.locator(".overlap-mark")).toBeVisible();
			await target.tap({ force: true });
			await expect(openTalk(page)).toBeVisible();
		});
	}
});

test.describe("without JavaScript", () => {
	test.use({ javaScriptEnabled: false });

	test("says what the page needs and links to the hub", async ({ page }) => {
		await openApp(page);
		await expect(page.getByRole("paragraph")).toHaveText(
			"This page needs JavaScript to show the sessions, but the schedule is also on the congress hub.",
		);
		await expect(
			page.getByRole("link", { name: "congress hub" }),
		).toHaveAttribute(
			"href",
			"https://events.ccc.de/congress/2026/hub/en/schedule/",
		);
	});
});
