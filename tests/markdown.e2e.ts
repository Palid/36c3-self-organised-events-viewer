import AxeBuilder from "@axe-core/playwright";
import type {
	Browser,
	BrowserContextOptions,
	Locator,
	Page,
} from "@playwright/test";
import type { Payload, Settings, WireSession } from "../src/core/types";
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
const HUB = "https://events.ccc.de/congress/2026/hub/en/event";
const PAGE = "https://c3.example/page";
const LONG = `${PAGE}/${"long-part-".repeat(20)}`;

const TEXT = `A **bold**, *italic* and ~~struck~~ word with \`code_here\`.
A second line for Bürger*innen.

# First heading

See [the **page**](${PAGE}) or ${LONG}.

## Smaller heading

- one
  1. nested one
  2. nested two
- two

3. third
5. fifth

> A quoted line

---

\`\`\`
**kept** ${"wide_".repeat(40)}
  as typed
\`\`\`

![A picture](https://c3.example/picture.png)`;

const PLAIN =
	"A bold, italic and struck word with code_here. A second line for Bürger*innen. First heading See the page or";

const HOSTILE = `<script>window.hacked = true</script>
<img src="https://c3.example/a.png" onerror="window.hacked = true">
<iframe src="https://c3.example/"></iframe>
<a href="javascript:window.hacked = true">raw link</a>
![pixel](https://c3.example/pixel.png)
[one](javascript:window.hacked=true)
[two](JaVaScRiPt:window.hacked=true)
[three](java\tscript:window.hacked=true)
[four](&#106;avascript&colon;window.hacked=true)
[five](data:text/html,<script>window.hacked=true</script>)
[six](vbscript:hacked)
[seven](//c3.example/)
[eight]([url](javascript:window.hacked=true))
**open [marks`;

const SHORTER =
	"## What to expect\n\nA **short** text that is still longer than eighty characters, with a [link](/congress/).";

const WIDE = `Bring your own radio, see [the list](${PAGE}).
| Time | Station | Frequency | Operator | Language | Notes |
| :--- | :---: | ---: | --- | --- | --- |
| 20:00 | **Kurzwelle** | 6070 | Funkamateure | Deutsch | https://c3.example/${"antenna-".repeat(20)} |
| 21:30 | Mittelwelle | 981 | Rundfunkfreunde | English \\| Deutsch | ${"Antenne".repeat(12)} |
| 23:00 | Langwelle |

Everyone is welcome, with or without a licence.`;

const grid = (columns: number): string =>
	["a", "-", "b", "c", "d"]
		.map((cell) => `|${`${cell}|`.repeat(columns)}`)
		.join("\n");

const SMALL =
	"| Day | Workshop |\n| --- | --- |\n| 1 | Soldering for people who have never held an iron |";

const COLUMNS_100 = grid(100);
const COLUMNS_101 = grid(101);

const session = (
	id: string,
	description: string,
	abstract?: string,
): WireSession => ({
	id,
	title: `Session ${id}`,
	start: "2026-12-27T12:10:00+01:00",
	minutes: 40,
	day: 1,
	room: "access",
	type: "official",
	languages: ["en"],
	speakers: [],
	recorded: null,
	interpretations: [],
	format: "Talk",
	url: `${HUB}/${id}/`,
	description,
	...(abstract && { abstract }),
});

const isPhone = ({ viewport }: { viewport: { width: number } | null }) =>
	(viewport?.width ?? 0) < 1080;

async function start(
	page: Page,
	search: string,
	settings: Partial<Settings> = {},
): Promise<void> {
	await page.addInitScript(
		(value) => localStorage.setItem("sessions-settings", value),
		JSON.stringify({ version: 1, ...settings }),
	);
	await fixClock(page, NOON);
	await mockSessions(page, {
		version: 1,
		days: real.days,
		tracks: real.tracks,
		skipped: [],
		sessions: [
			session("marked", TEXT),
			session("hostile", HOSTILE),
			session("both", TEXT, SHORTER),
			session("address", PAGE, "She plays slow records. ".repeat(5).trim()),
			session(
				"hub",
				"Meet the [Awareness-Team](/congress/2026/infos/#awareness) or [another host](//evil.example/x).",
			),
			session("wide", WIDE),
			session(
				"tables",
				`${WIDE}\n\n${SMALL}`,
				`${SMALL}\n\n${"Sit down and solder. ".repeat(5)}`,
			),
			session("columns-100", COLUMNS_100),
			session("columns-101", COLUMNS_101),
			session("simple", "First line.\nSecond line.\n\nSecond paragraph."),
		],
	} satisfies Payload);
	await openApp(page, search);
}

const textIn = (page: Page): Locator => page.locator(".markdown");

const expectWithin = async (outer: Locator, inner: Locator): Promise<void> => {
	const box = await outer.boundingBox();
	if (!box) throw new Error("The text is not on screen");
	for (const element of await inner.all()) {
		const own = await element.boundingBox();
		if (!own) throw new Error("An element of the text is not on screen");
		expect(own.x).toBeGreaterThanOrEqual(box.x - 1);
		expect(own.x + own.width).toBeLessThanOrEqual(box.x + box.width + 1);
	}
};

test("the details show each kind of Markdown", async ({ page }) => {
	await start(page, "?s=marked");
	const text = textIn(page);

	await expect(text.locator("p").first()).toHaveText(
		"A bold, italic and struck word with code_here. A second line for Bürger*innen.",
	);
	await expect(text.locator("strong")).toHaveText(["bold", "page"]);
	await expect(text.locator("em")).toHaveText("italic");
	await expect(text.locator("s")).toHaveText("struck");
	await expect(text.locator("p code")).toHaveText("code_here");

	await expect(
		text.getByRole("heading", { name: "First heading", level: 3 }),
	).toBeVisible();
	await expect(
		text.getByRole("heading", { name: "Smaller heading", level: 4 }),
	).toBeVisible();

	await expect(text.locator(":scope > ul > li")).toHaveCount(2);
	await expect(text.locator("ul ol > li")).toHaveText([
		"nested one",
		"nested two",
	]);
	expect(
		await text
			.locator(":scope > ol > li")
			.evaluateAll((all) => all.map((item) => (item as HTMLLIElement).value)),
	).toEqual([3, 5]);
	await expect(text.locator("blockquote")).toHaveText("A quoted line");
	await expect(text.getByRole("separator")).toBeVisible();
	await expect(text.locator("pre")).toContainText(/^\*\*kept\*\* wide_/);

	const links = text.getByRole("link");
	await expect(links).toHaveText(["the page", LONG, "A picture"]);
	const addresses = [PAGE, LONG, "https://c3.example/picture.png"];
	for (const [index, address] of addresses.entries()) {
		const link = links.nth(index);
		await expect(link).toHaveAttribute("href", address);
		await expect(link).toHaveAttribute("target", "_blank");
		await expect(link).toHaveAttribute("rel", "noopener noreferrer");
	}
	await expect(text.locator("img")).toHaveCount(0);
});

test("a path on the hub becomes a link", async ({ page }) => {
	await start(page, "?s=hub");
	const link = textIn(page).getByRole("link", { name: "Awareness-Team" });
	await expect(link).toHaveAttribute(
		"href",
		"https://events.ccc.de/congress/2026/infos/#awareness",
	);
	await expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

test("an address that leaves out the scheme stays text", async ({ page }) => {
	await start(page, "?s=hub");
	const text = textIn(page);
	await expect(text).toHaveText("Meet the Awareness-Team or another host.");
	await expect(text.getByRole("link")).toHaveText(["Awareness-Team"]);
});

test("long addresses and code wrap inside the details", async ({ page }) => {
	await start(page, "?s=marked");
	const text = textIn(page);
	await expect(text).toBeVisible();
	await expectWithin(text, text.locator("p, a, pre, li, blockquote, hr"));
	expect(
		await text.evaluate((element) => {
			const scroller = element.closest("dialog, .details-pane");
			if (!scroller) throw new Error("The text is not in the details");
			return scroller.scrollWidth - scroller.clientWidth;
		}),
	).toBe(0);
});

test("a text without marks keeps its paragraphs and lines", async ({
	page,
}) => {
	await start(page, "?s=simple");
	const paragraphs = textIn(page).locator("p");
	await expect(paragraphs).toHaveCount(2);
	const [first, second] = await paragraphs.evaluateAll((all) =>
		all.map((element) => {
			const { top, bottom } = element.getBoundingClientRect();
			return {
				top,
				bottom,
				line: parseFloat(getComputedStyle(element).lineHeight),
			};
		}),
	);
	if (!first || !second) throw new Error("A paragraph is missing");
	expect(first.bottom - first.top).toBeCloseTo(2 * first.line, 0);
	expect(second.top - first.bottom).toBeCloseTo(first.line, 0);
});

test("a hostile text stays text", async ({ page, baseURL }) => {
	const foreign: string[] = [];
	page.on("request", (request) => {
		const url = request.url();
		if (!url.startsWith(`${baseURL}/`)) foreign.push(url);
	});
	const dialogs: string[] = [];
	page.on("dialog", async (dialog) => {
		dialogs.push(dialog.message());
		await dialog.dismiss();
	});

	await start(page, "?s=hostile");
	const text = textIn(page);
	await expect(text).toContainText("<script>window.hacked = true</script>");
	await expect(text).toContainText('onerror="window.hacked = true"');
	await expect(text.locator("script, img, iframe, [onerror]")).toHaveCount(0);
	expect(
		await text
			.locator("a")
			.evaluateAll((all) => all.map((link) => link.getAttribute("href"))),
	).toEqual([
		"https://c3.example/a.png",
		"https://c3.example/",
		"https://c3.example/pixel.png",
	]);

	for (const word of ["one", "two", "four", "six", "seven", "eight"]) {
		await expect(text.getByRole("link", { name: word })).toHaveCount(0);
	}
	await text.click({ position: { x: 5, y: 5 } });
	await page.waitForLoadState("networkidle");
	expect(await page.evaluate(() => "hacked" in window)).toBe(false);
	expect(foreign).toEqual([]);
	expect(dialogs).toEqual([]);
});

const openMore = async (page: Page): Promise<Locator> => {
	const box = page.locator("details");
	await box.locator("summary").click();
	await expect(box).toHaveAttribute("open");
	await expect(box).not.toHaveAttribute("data-moving");
	return box;
};

test("both texts of a session show their Markdown", async ({ page }) => {
	await start(page, "?s=both");
	const [first, second] = [textIn(page).first(), textIn(page).last()];
	await expect(
		first.getByRole("heading", { name: "What to expect", level: 3 }),
	).toBeVisible();
	await expect(first.getByRole("link", { name: "link" })).toHaveAttribute(
		"href",
		"https://events.ccc.de/congress/",
	);
	await expect(second).toBeHidden();

	await openMore(page);
	await expect(
		second.getByRole("heading", { name: "First heading", level: 3 }),
	).toBeVisible();
	await expect(second.locator("ul ol > li")).toHaveCount(2);
	await expect(second.locator("pre")).toBeVisible();
	await expectWithin(second, second.locator("p, a, pre, li, blockquote, hr"));
});

test("the disclosure eases to the height of the Markdown inside", async ({
	page,
}) => {
	await start(page, "?s=both");
	const target = await page.locator("details").evaluate((box) => {
		box.querySelector("summary")?.click();
		const inner = box.querySelector(".disclosure__content");
		const effect = inner?.getAnimations()[0]?.effect as KeyframeEffect;
		return Number.parseFloat(String(effect.getKeyframes().at(-1)?.height));
	});
	const content = page.locator(".disclosure__content");
	await expect(page.locator("details")).not.toHaveAttribute("data-moving");
	const heights = await content.evaluate((inner) => ({
		box: inner.getBoundingClientRect().height,
		content: inner.scrollHeight,
	}));
	expect(heights.box).toBeCloseTo(target, 0);
	expect(heights.content - heights.box).toBeLessThan(1);
	expect(target).toBeGreaterThan(500);
});

const tableIn = (scope: Locator): Locator =>
	scope.getByRole("group", { name: "Table" });

const sidewaysRoom = (element: Element): number =>
	element.scrollWidth - element.clientWidth;

const expectWideTable = async (page: Page, tab: string): Promise<void> => {
	const text = textIn(page);
	const box = tableIn(text);
	await expect(box.getByRole("columnheader")).toHaveText([
		"Time",
		"Station",
		"Frequency",
		"Operator",
		"Language",
		"Notes",
	]);
	await expect(box.getByRole("row")).toHaveCount(4);
	await expect(
		box.getByRole("cell", { name: "English | Deutsch" }),
	).toBeVisible();
	await expect(box.locator("strong")).toHaveText("Kurzwelle");
	for (const [name, side] of [
		["20:00", "left"],
		["Kurzwelle", "center"],
		["6070", "right"],
	] as const) {
		await expect(box.getByRole("cell", { name })).toHaveCSS("text-align", side);
	}

	expect(await box.evaluate(sidewaysRoom)).toBeGreaterThan(0);
	expect(
		await text.evaluate((element) => {
			const scroller = element.closest("dialog, .details-pane");
			if (!scroller) throw new Error("The text is not in the details");
			return [scroller, document.documentElement].map(
				(outer) => outer.scrollWidth - outer.clientWidth,
			);
		}),
	).toEqual([0, 0]);
	await expect(text.locator(":scope > p")).toHaveCount(2);
	await expectWithin(text, text.locator(":scope > *"));
	const width = (locator: Locator) =>
		locator.evaluate((element) => element.getBoundingClientRect().width);
	expect(await width(text.locator("p").first())).toBeCloseTo(
		await width(text),
		0,
	);
	for (const cell of await box.locator("th, td").all()) {
		expect(await cell.evaluate(sidewaysRoom)).toBeLessThanOrEqual(0);
	}

	await text.getByRole("link", { name: "the list" }).focus();
	await page.keyboard.press(tab);
	await expect(box).toBeFocused();
	await expect(box).toHaveCSS("outline-style", "solid");
	// WebKit scrolls only while the key is held.
	await page.keyboard.press("ArrowRight", { delay: 100 });
	await expect
		.poll(() => box.evaluate((element) => element.scrollLeft))
		.toBeGreaterThan(0);
};

test("a wide table scrolls inside its own box", async ({ page }) => {
	await start(page, "?s=wide");
	await expectWideTable(page, "Tab");
});

const checkIn = async (
	browser: Browser,
	options: BrowserContextOptions,
	check: (page: Page) => Promise<void>,
): Promise<void> => {
	try {
		const context = await browser.newContext({
			...options,
			serviceWorkers: "block",
		});
		const page = await context.newPage();
		const errors: string[] = [];
		page.on("pageerror", (error) => errors.push(String(error)));
		await check(page);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
};

test("a wide table scrolls inside its own box in WebKit", async ({
	playwright,
	baseURL,
	viewport,
	hasTouch,
}) => {
	const browser = await playwright.webkit.launch();
	await checkIn(
		browser,
		{ baseURL: String(baseURL), viewport, hasTouch },
		async (page) => {
			await start(page, "?s=wide");
			await expectWideTable(page, "Alt+Tab");
		},
	);
});

const expectTableOf100Columns = async (page: Page): Promise<void> => {
	await start(page, "?s=columns-100");
	await expect(textIn(page).locator("table")).toHaveCount(1);
	await expect(textIn(page).locator("th")).toHaveCount(100);
	await expect(textIn(page).locator("tbody tr")).toHaveCount(3);
};

const expectTextOf101Columns = async (page: Page): Promise<void> => {
	await start(page, "?s=columns-101");
	await expect(textIn(page)).toHaveText(COLUMNS_101);
	await expect(textIn(page).locator("table")).toHaveCount(0);
};

for (const [name, check] of [
	["100 columns are a table", expectTableOf100Columns],
	["101 columns stay text", expectTextOf101Columns],
] as const) {
	test(name, async ({ page }) => check(page));

	test(`${name} in WebKit`, async ({
		playwright,
		baseURL,
		viewport,
		hasTouch,
	}) => {
		const browser = await playwright.webkit.launch();
		await checkIn(
			browser,
			{ baseURL: String(baseURL), viewport, hasTouch },
			check,
		);
	});
}

test("both texts of a session show their tables", async ({ page }) => {
	await start(page, "?s=tables");
	const [first, second] = [textIn(page).first(), textIn(page).last()];
	const small = tableIn(first);
	await expect(small.getByRole("columnheader")).toHaveText(["Day", "Workshop"]);
	expect(await small.evaluate(sidewaysRoom)).toBe(0);
	expect(
		await small.evaluate(
			(box) => box.clientWidth - (box.querySelector("table")?.clientWidth ?? 0),
		),
	).toBe(0);

	await openMore(page);
	await expect(tableIn(second)).toHaveCount(2);
	await expect(tableIn(second).first().getByRole("row")).toHaveCount(4);
	await expect(tableIn(second).last().getByRole("row")).toHaveCount(2);
});

test("a text that is only an address becomes a link", async ({ page }) => {
	await start(page, "?s=address");
	await expect(textIn(page)).toHaveCount(2);
	await expect(
		textIn(page).first().getByRole("link", { name: PAGE }),
	).toHaveAttribute("href", PAGE);
});

test("a link has a focus ring", async ({ page }) => {
	await start(page, "?s=marked");
	const link = textIn(page).getByRole("link", { name: "the page" });
	await page.keyboard.press("Tab");
	await link.focus();
	await expect(link).toBeFocused();
	await expect(link).toHaveCSS("outline-style", "solid");
	await expect(link).toHaveCSS("outline-width", "3px");
});

for (const theme of ["light", "dark"] as const) {
	for (const [content, id] of [
		["text", "both"],
		["tables", "tables"],
	]) {
		test(`axe finds nothing in the ${content}, ${theme} theme`, async ({
			page,
		}) => {
			await start(page, `?s=${id}`, { theme });
			await openMore(page);
			await expect(textIn(page).last()).toBeVisible();
			const { violations } = await new AxeBuilder({ page })
				.withTags([
					"wcag2a",
					"wcag2aa",
					"wcag21a",
					"wcag21aa",
					"wcag22aa",
					"best-practice",
				])
				.analyze();
			expect(
				violations.map(({ id, nodes }) => [id, ...nodes.map((n) => n.target)]),
			).toEqual([]);
		});
	}
}

test.describe("wide screen", () => {
	test.skip(isPhone, "The phone's lists show no description");

	const oneLine = (text: string) => text.replaceAll(/\s+/g, " ");

	test("the List shows the description without marks", async ({ page }) => {
		await start(page, "?view=list");
		const line = page
			.locator("article", { hasText: "Session marked" })
			.locator(".list-view__line");
		expect(oneLine(await line.innerText())).toContain(PLAIN);
	});

	test("the Table shows the description without marks", async ({ page }) => {
		await start(page, "?view=table");
		const cell = page
			.getByRole("row", { name: "Session marked" })
			.locator(".is-description");
		await expect(cell).toContainText("A bold, italic and struck word");
		const title = (await cell.getAttribute("title")) ?? "";
		expect(oneLine(title)).toContain(PLAIN);
		expect(title).not.toContain("](");
	});

	test("the lists and the search read a table as words", async ({ page }) => {
		await start(page, "?view=list&q=23:00%20langwelle");
		const lines = page.locator(".list-view__line");
		await expect(lines).toHaveCount(2);
		const words = oneLine(await lines.first().innerText());
		expect(words).toContain(
			"the list. Time Station Frequency Operator Language Notes 20:00 Kurzwelle 6070",
		);
		expect(words).not.toMatch(/---|\| [A-Z:]*-/);
		await page.goto("/?view=list&q=---");
		await expect(page.locator(".list-view__title")).toHaveCount(0);
	});

	test("the search finds words that marks interrupt", async ({ page }) => {
		await start(page, "?view=list&q=the%20page%20or");
		await expect(page.locator(".list-view__title")).toHaveText([
			"Session marked",
			"Session both",
		]);
	});
});
