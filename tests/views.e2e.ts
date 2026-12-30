import type { Locator, Page } from "@playwright/test";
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

type Payload = typeof sample;
type Session = Payload["sessions"][number] & { host?: string };

test.skip(({ viewport }) => (viewport?.width ?? 0) < 1080, "desktop views");

const HALLS = ["access", "distribute", "fork", "inspect", "modify"];
const AFTERNOON = "2026-12-27T14:00:00+01:00";

// German is off by default, so these are the English and language-free sessions running at 12:05.
const ON_NOW = [
	"Frikadellendiplom (Hygieneschulung nach §§ 42, 43 IfSG)",
	"Welcome to the House of Tea \\o/ <3 (from 11h00 on)",
	"Workshop for the cutest LED earrings/pins EVER! (45 minutes) (DE/ENG)",
	"Opening Jam",
	"Hacking LLMs for Feminism",
	"They Can’t Stop the Signal",
	"Notes from AI Hell",
	"Fake Devs, Real Threat: Disrupting the DPRK IT Worker Pipeline",
	"Nomi and Co’s birthday party",
	"Glory Nails",
	"3D-Wackelkarten & Moiré zum Selbermachen",
	"The Dream Machine",
];

async function open(
	page: Page,
	search = "",
	{ time = NOON, payload = sample as unknown } = {},
): Promise<void> {
	await fixClock(page, time);
	await mockSessions(page, payload);
	await openApp(page, search);
	await expect(main(page).getByRole("button").first()).toBeVisible();
}

const main = (page: Page) => page.getByRole("main");
const jumpBar = (page: Page) =>
	page.getByRole("navigation", { name: "Jump to a time" });
const jumpButton = (page: Page, name: string) =>
	jumpBar(page).getByRole("button", { name, exact: true });
const pressedJumps = (page: Page) =>
	jumpBar(page).getByRole("button", { pressed: true });
const viewButton = (page: Page, name: string) =>
	page
		.getByRole("group", { name: "View" })
		.getByRole("button", { name, exact: true });
const groupHeadings = (page: Page) =>
	main(page).getByRole("heading", { level: 2 });
const titles = (page: Page) =>
	main(page).getByRole("heading", { level: 3 }).getByRole("button");
const details = (page: Page) =>
	page.getByRole("complementary", { name: "Session details" });
const table = (page: Page) =>
	page.getByRole("table", { name: "Sessions on Sun 27 Dec" });
const columnHeader = (page: Page, name: string) =>
	table(page).getByRole("columnheader", { name, exact: true });
const sortHeader = (page: Page, name: string) =>
	columnHeader(page, name).getByRole("button");
const sessionRows = (page: Page) =>
	table(page)
		.getByRole("row")
		.filter({ has: page.getByRole("button", { name: /^Details: / }) });
const tableRow = (page: Page, title: string) =>
	table(page)
		.getByRole("row")
		.filter({
			has: page.getByRole("button", {
				name: `Details: ${title}`,
				exact: true,
			}),
		});
const block = (page: Page, title: string) =>
	main(page).getByRole("article").filter({ hasText: title });

// The scrolling area has no role; positions are measured from its top edge.
const scroller = (page: Page) => page.locator(".desktop-shell__list");

async function box(locator: Locator) {
	const found = await locator.boundingBox();
	if (!found) throw new Error("not on screen");
	return found;
}

const fromTop = async (page: Page, locator: Locator) =>
	(await box(locator)).y - (await box(scroller(page))).y;

async function wheel(page: Page, by: number): Promise<void> {
	await scroller(page).hover();
	await page.mouse.wheel(0, by);
}

async function column(page: Page, name: string): Promise<string[]> {
	const headers = await table(page).locator("thead th").allTextContents();
	const index = headers.findIndex((text) => text.startsWith(name));
	expect(index, `column ${name}`).toBeGreaterThanOrEqual(0);
	return sessionRows(page).evaluateAll(
		(rows, at) => rows.map((row) => row.children[at]?.textContent ?? ""),
		index,
	);
}

const inOrder = (values: string[]) =>
	values.toSorted((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));

const colourOf = (locator: Locator) =>
	locator.evaluate((element) => getComputedStyle(element).color);

const paint = (article: Locator) =>
	article.locator(":scope > div").evaluate((body) => {
		const style = getComputedStyle(body);
		return {
			background: style.backgroundColor,
			outline: `${style.borderTopWidth} ${style.borderTopStyle}`,
		};
	});

type Look = "outline" | "pale" | "full";

async function lookOf(page: Page, title: string): Promise<Look> {
	const { background, outline } = await paint(block(page, title));
	const [plain, hover] = await page.evaluate(() =>
		["var(--bg)", "var(--hover)"].map((value) => {
			const probe = document.createElement("div");
			probe.style.background = value;
			document.body.append(probe);
			const colour = getComputedStyle(probe).backgroundColor;
			probe.remove();
			return colour;
		}),
	);
	if (outline === "1px solid" && background === plain) return "outline";
	return background === hover ? "pale" : "full";
}

const withSecondDay = (): Payload => ({
	...sample,
	sessions: [
		...sample.sessions,
		...sample.sessions.map((s) => ({
			...s,
			id: `${s.id}-second`,
			day: 2,
			start: s.start.replace("2026-12-27", "2026-12-28"),
		})),
	],
});

const withHosts = (hosts: Record<string, string>) => ({
	...sample,
	sessions: sample.sessions.map((s): Session => {
		const host = hosts[s.title];
		return host ? { ...s, host } : s;
	}),
});

test.describe("list", () => {
	test("On now lists the sessions with most time left first, the long ones last, and folds after four", async ({
		page,
	}) => {
		await open(page);
		await expect(groupHeadings(page).first()).toHaveText("On now");
		const onNow = main(page)
			.locator("section")
			.filter({ has: page.getByRole("heading", { name: "On now" }) });
		const onNowTitles = onNow.getByRole("heading", { level: 3 });
		await expect(onNow).toContainText("most time left first");
		await expect(onNowTitles).toHaveText(ON_NOW.slice(0, 4));

		await page.getByRole("button", { name: "Show 8 more on now" }).click();

		await expect(onNowTitles).toHaveText(ON_NOW);
		await expect(onNowTitles.nth(4).getByRole("button")).toBeFocused();
		await expect(page.getByRole("button", { name: /more on now/ })).toHaveCount(
			0,
		);
	});

	test("groups what is coming by start time, earliest first, and puts finished sessions last", async ({
		page,
	}) => {
		await open(page);
		await expect(groupHeadings(page).nth(1)).toHaveText("12:10");
		const [first, ...times] = await groupHeadings(page).allTextContents();
		expect(first).toBe("On now");
		expect(times.length).toBeGreaterThan(5);
		for (const time of times) expect(time).toMatch(/^\d\d:\d\d$/);
		expect(times).toEqual([...new Set(times)].sort());
		const next = main(page)
			.locator("section")
			.filter({ has: page.getByRole("heading", { name: "12:10" }) });
		await expect(next).toContainText("in 5 min");
		await expect(next.getByRole("heading", { level: 3 })).toHaveText([
			"The big lobby hack? EU Digital Omnibus targeting GDPR",
		]);
		await expect(
			page.getByRole("heading", { name: "Say It Out Loud" }),
		).toHaveCount(0);

		await page.getByRole("checkbox", { name: "Show finished" }).check();

		await expect(groupHeadings(page).last()).toHaveText("Finished");
		await expect(
			main(page).locator("section").last().getByRole("heading", { level: 3 }),
		).toContainText([/^Say It Out Loud/]);
	});

	test("shows the details of the first session until another one is opened", async ({
		page,
	}) => {
		await open(page);
		const heading = details(page).getByRole("heading", { level: 2 });
		await expect(heading).toHaveText(ON_NOW[0] as string);
		await titles(page).nth(2).click();
		await expect(heading).toHaveText(ON_NOW[2] as string);
		await expect(
			details(page).getByRole("button", { name: "Close details" }),
		).toHaveCount(0);
	});

	test("marks only the open session's button as current", async ({ page }) => {
		await open(page);
		const current = main(page).locator('[aria-current="true"]');
		await expect(current).toHaveText([ON_NOW[0] as string]);
		await titles(page).nth(2).click();
		await expect(current).toHaveText([ON_NOW[2] as string]);
	});
});

test.describe("table", () => {
	test("is divided into On now, Coming up and Finished, each in time order", async ({
		page,
	}) => {
		await open(page, "?view=table");
		const section = (name: string) =>
			table(page).getByRole("rowheader", { name, exact: true });
		await expect(section("On now")).toBeVisible();
		await expect(section("Coming up")).toBeVisible();
		await expect(section("Finished")).toHaveCount(0);
		await expect(columnHeader(page, "Date")).toHaveAttribute(
			"aria-sort",
			"ascending",
		);

		await page.getByRole("checkbox", { name: "Show finished" }).check();
		await expect(section("Finished")).toBeAttached();

		const groups = await table(page)
			.locator("tbody")
			.evaluateAll((bodies) =>
				(bodies as HTMLTableSectionElement[]).map((body) => ({
					name: body.rows[0]?.textContent,
					times: [...body.rows]
						.slice(1)
						.map((row) => row.cells[0]?.textContent ?? ""),
				})),
			);
		expect(groups.map((group) => group.name)).toEqual([
			"On now",
			"Coming up",
			"Finished",
		]);
		for (const { times } of groups) {
			expect(times.length).toBeGreaterThan(0);
			expect(times).toEqual(times.toSorted());
		}
		const [onNow, comingUp, finished] = groups.map((group) => group.times);
		expect(onNow?.every((time) => time <= "12:05")).toBe(true);
		expect(comingUp?.every((time) => time > "12:05")).toBe(true);
		expect(finished?.every((time) => time < "12:05")).toBe(true);
	});

	test("shows a repeated start time in a muted colour", async ({ page }) => {
		await open(page, "?view=table");
		const distribute = tableRow(
			page,
			"Securing Future Railway Radio – What we can learn from GSM-R",
		).getByRole("cell", { name: "12:30" });
		const inspect = tableRow(
			page,
			"Reclaiming handwriting: from AI politics to Calligraphy Hacking and Humanities Maker Labs",
		).getByRole("cell", { name: "12:30" });
		const earlier = tableRow(
			page,
			"The big lobby hack? EU Digital Omnibus targeting GDPR",
		).getByRole("cell", { name: "12:10" });
		const plain = await colourOf(earlier);
		const repeated = [await colourOf(distribute), await colourOf(inspect)];
		expect(repeated.filter((colour) => colour === plain)).toHaveLength(1);

		await sortHeader(page, "Title").click();
		await expect(columnHeader(page, "Title")).toHaveAttribute(
			"aria-sort",
			"ascending",
		);
		expect(await colourOf(distribute)).toBe(plain);
		expect(await colourOf(inspect)).toBe(plain);
	});

	test("sorts by a heading in both directions and goes back to time order", async ({
		page,
	}) => {
		await open(page, "?view=table");
		const timeOrder = await column(page, "Title");
		const room = columnHeader(page, "Room");

		await sortHeader(page, "Room").click();
		await expect(room).toHaveAttribute("aria-sort", "ascending");
		const arrow = sortHeader(page, "Room").locator("svg path");
		await expect(arrow).toHaveAttribute("d", /^M8 6L12 2L16 6/);
		await expect(columnHeader(page, "Date")).toHaveAttribute(
			"aria-sort",
			"none",
		);
		await expect(main(page).getByText("Sorted by room")).toBeVisible();
		await expect(jumpBar(page)).toHaveCount(0);
		for (const name of ["On now", "Coming up"]) {
			await expect(
				table(page).getByRole("rowheader", { name, exact: true }),
			).toHaveCount(0);
		}
		const ascending = await column(page, "Room");
		expect(ascending).toHaveLength(timeOrder.length);
		expect(new Set(ascending).size).toBeGreaterThan(10);
		expect(ascending).toEqual(inOrder(ascending));

		await sortHeader(page, "Room").click();
		await expect(room).toHaveAttribute("aria-sort", "descending");
		await expect(arrow).toHaveAttribute("d", /^M8 18L12 22L16 18/);
		expect(await column(page, "Room")).toEqual(inOrder(ascending).reverse());

		await page.getByRole("button", { name: "Back to time order" }).click();
		await expect(
			page.getByRole("button", { name: "Fields", exact: true }),
		).toBeFocused();
		await expect(jumpBar(page)).toBeVisible();
		await expect(columnHeader(page, "Date")).toHaveAttribute(
			"aria-sort",
			"ascending",
		);
		await expect(room).toHaveAttribute("aria-sort", "none");
		await expect(main(page).getByText("Sorted by room")).toHaveCount(0);
		expect(await column(page, "Title")).toEqual(timeOrder);
	});

	test("keeps empty values last in both directions", async ({ page }) => {
		await open(page, "?view=table");
		await sortHeader(page, "Description").click();
		for (const direction of ["ascending", "descending"]) {
			await expect(columnHeader(page, "Description")).toHaveAttribute(
				"aria-sort",
				direction,
			);
			const values = await column(page, "Description");
			const filled = values.filter((value) => value !== "");
			expect(filled.length).toBeGreaterThan(5);
			expect(values.length - filled.length).toBeGreaterThan(5);
			const sorted = inOrder(filled);
			if (direction === "descending") sorted.reverse();
			expect(values.slice(0, filled.length)).toEqual(sorted);
			if (direction === "ascending") {
				await sortHeader(page, "Description").click();
			}
		}
	});

	test("names the host in the sort note", async ({ page }) => {
		await open(page, "?view=table", {
			payload: withHosts({
				"The big lobby hack? EU Digital Omnibus targeting GDPR": "Mike",
				"Key Knowledge for Model Citizens (Lockpicking)": "Zulu",
				"Celestial navigation with lots of math": "Alpha",
			}),
		});
		await page.getByRole("button", { name: "Fields", exact: true }).click();
		await page
			.getByRole("dialog", { name: "Fields" })
			.getByRole("checkbox", { name: "Hosted by as a table column" })
			.check();
		await page.keyboard.press("Escape");

		await sortHeader(page, "Hosted by").click();
		await expect(main(page).getByText("Sorted by host")).toBeVisible();
		let hosts = await column(page, "Hosted by");
		expect(hosts.slice(0, 3)).toEqual(["Alpha", "Mike", "Zulu"]);
		expect(new Set(hosts.slice(3))).toEqual(new Set([""]));

		await sortHeader(page, "Hosted by").click();
		await expect(columnHeader(page, "Hosted by")).toHaveAttribute(
			"aria-sort",
			"descending",
		);
		hosts = await column(page, "Hosted by");
		expect(hosts.slice(0, 3)).toEqual(["Zulu", "Mike", "Alpha"]);
		expect(new Set(hosts.slice(3))).toEqual(new Set([""]));
	});

	test("keeps the start and Title in sight at 1080px with the details open", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1080, height: 780 });
		await open(page, "?view=table");
		const title = "The big lobby hack? EU Digital Omnibus targeting GDPR";
		const headers = table(page).getByRole("columnheader");
		await expect(columnHeader(page, "Room")).toBeVisible();
		const before = await headers.count();

		await page.getByRole("button", { name: `Details: ${title}` }).click();
		await expect(details(page)).toBeVisible();
		await expect.poll(() => headers.count()).toBeLessThan(before);
		await expect(headers.nth(0)).toHaveText(/^Date/);
		await expect(headers.nth(1)).toHaveText(/^Title/);

		const area = await box(scroller(page));
		for (const header of [headers.nth(0), headers.nth(1)]) {
			const found = await box(header);
			expect(found.width).toBeGreaterThan(40);
			expect(found.x).toBeGreaterThanOrEqual(area.x);
			expect(found.x + found.width).toBeLessThanOrEqual(area.x + area.width);
		}
		await expect
			.poll(() =>
				scroller(page).evaluate(
					(element) => element.scrollWidth - element.clientWidth,
				),
			)
			.toBeLessThanOrEqual(0);
		await expect(
			tableRow(page, title).getByRole("cell", { name: "12:10" }),
		).toBeVisible();

		await details(page).getByRole("button", { name: "Close details" }).click();
		await expect(details(page)).toHaveCount(0);
		await expect(headers).toHaveCount(before);
	});

	test("marks only the open session's button as current", async ({ page }) => {
		await open(page, "?view=table");
		const current = table(page).locator('[aria-current="true"]');
		await expect(current).toHaveCount(0);
		for (const title of [
			"Opening Jam",
			"The big lobby hack? EU Digital Omnibus targeting GDPR",
		]) {
			await page.getByRole("button", { name: `Details: ${title}` }).click();
			await expect(current).toHaveCount(1);
			await expect(current).toHaveAccessibleName(`Details: ${title}`);
			await expect(details(page).getByRole("heading", { level: 2 })).toHaveText(
				title,
			);
		}
	});
});

test.describe("fahrplan", () => {
	test("shows the five main halls across and places sessions at 4px a minute", async ({
		page,
	}) => {
		await open(page, "?view=plan");
		await expect(groupHeadings(page)).toHaveText(HALLS);
		const early = await box(block(page, "Notes from AI Hell"));
		const later = await box(block(page, "Securing Future Railway Radio"));
		expect(later.y - early.y).toBeCloseTo(55 * 4, 0);
		expect(later.x).toBeCloseTo(early.x, 0);
		expect(early.height).toBeCloseTo(40 * 4 - 4, 0);

		const columns = [];
		for (const title of [
			"They Can’t Stop the Signal",
			"Notes from AI Hell",
			"The big lobby hack?",
			"KI-Bullshit im Beruf",
			"Fake Devs, Real Threat",
		]) {
			columns.push((await box(block(page, title))).x);
		}
		expect(columns).toEqual(columns.toSorted((a, b) => a - b));
		expect(new Set(columns).size).toBe(5);
		await expect(block(page, "Hacking LLMs for Feminism")).toHaveCount(0);
	});

	test("shows the chosen rooms instead of the halls", async ({ page }) => {
		await open(page, "?view=plan");
		const filters = page.getByRole("complementary", {
			name: "Day and filters",
		});
		await filters.getByRole("button", { name: /^Room/ }).click();
		await filters.getByRole("checkbox", { name: /^Hexenhaus/ }).check();
		await expect(groupHeadings(page)).toHaveText(["Hexenhaus"]);
		await expect(main(page).getByRole("article")).toHaveCount(1);
		await expect(block(page, "Hacking LLMs for Feminism")).toBeVisible();

		await filters.getByRole("checkbox", { name: /^fork/ }).check();
		await expect(groupHeadings(page)).toHaveText(["fork", "Hexenhaus"]);
		await filters.getByRole("checkbox", { name: /^access/ }).check();
		await expect(groupHeadings(page)).toHaveText([
			"access",
			"fork",
			"Hexenhaus",
		]);
		await expect(block(page, "The big lobby hack?")).toBeVisible();
		await expect(block(page, "Notes from AI Hell")).toHaveCount(0);
	});

	test("draws the line for now at the current time", async ({ page }) => {
		await open(page, "?view=plan");
		const line = scroller(page)
			.getByText("12:05", { exact: true })
			.locator("..");
		const noon = scroller(page)
			.getByText("12:00", { exact: true })
			.locator("..");
		await expect(line).toBeVisible();
		// The line is 3px high and centred on the time.
		expect((await box(line)).y + 1 - (await box(noon)).y).toBeCloseTo(5 * 4, 0);
	});

	test("has no line and no Now label once the last session is long over", async ({
		page,
	}) => {
		await open(page, "?view=plan", { time: "2026-12-27T23:30:00+01:00" });
		await expect(main(page).getByText("23:30", { exact: true })).toHaveCount(0);
		await expect(jumpButton(page, "Now")).toHaveCount(0);
		await expect(jumpButton(page, "11:00")).toBeVisible();
	});

	test("announces the matching blocks after the day is over", async ({
		page,
	}) => {
		await page.goto(`${DEBUG_URL}/?debug=day-over&view=plan`);
		const matches = page.locator(".plan-block:not(.is-dim)");
		await expect(matches.first()).toBeVisible();
		await expect(page.locator(".result-status")).toHaveText(
			`${await matches.count()} sessions`,
		);
	});

	test("while browsing outlines what the filters exclude and draws finished sessions pale", async ({
		page,
	}) => {
		await open(page, "?view=plan", { time: AFTERNOON });
		expect(await lookOf(page, "They Can’t Stop the Signal")).toBe("pale");
		expect(await lookOf(page, "Key Knowledge for Model Citizens")).toBe("full");
		expect(await lookOf(page, "Community Accountability")).toBe("outline");
		expect(await lookOf(page, "40C3: Opening Ceremony")).toBe("outline");

		await page.getByRole("checkbox", { name: /^German/ }).check();
		await expect
			.poll(() => lookOf(page, "40C3: Opening Ceremony"))
			.toBe("pale");
		expect(await lookOf(page, "Community Accountability")).toBe("full");
	});

	test("while searching outlines every session outside the results", async ({
		page,
	}) => {
		await open(page, "?view=plan", { time: AFTERNOON });
		await page
			.getByRole("searchbox", { name: "Search sessions" })
			.fill("signal");
		await expect
			.poll(() => lookOf(page, "Key Knowledge for Model Citizens"))
			.toBe("outline");
		expect(await lookOf(page, "They Can’t Stop the Signal")).toBe("pale");
		await expect(block(page, "40C3: Opening Ceremony")).toBeVisible();
	});

	test.describe("says why no block matches", () => {
		const search = (page: Page) =>
			page.getByRole("searchbox", { name: "Search sessions" });
		const lit = (page: Page) => page.locator(".plan-block:not(.is-dim)");

		async function expectReason(page: Page, text: string): Promise<void> {
			const reason = main(page).locator("span", { hasText: text });
			await expect(reason).toBeInViewport();
			await expect(page.locator(".result-status")).toHaveText(text);
			await expect(lit(page)).toHaveCount(0);
			await expect(groupHeadings(page)).toHaveText(HALLS);
		}

		test("when nothing on the day matches", async ({ page }) => {
			await open(page, "?view=plan");
			await jumpButton(page, "16:00").click();
			await search(page).fill("zeppelin");
			await expectReason(page, "No session on Day 1 matches “zeppelin”.");

			await main(page)
				.getByRole("button", { name: "Show all sessions" })
				.click();
			await expect(search(page)).toHaveValue("");
			await expect(lit(page).locator(".cover:focus")).toHaveCount(1);
			await expect(main(page).getByText(/^No session on Day/)).toHaveCount(0);
		});

		test("when the filters hide the matches", async ({ page }) => {
			await open(page, "?view=plan");
			await search(page).fill("opening ceremony");
			await expectReason(page, "1 match is hidden by your filters.");

			await main(page).getByRole("button", { name: "Show them" }).click();
			await expect(lit(page)).toHaveCount(1);
			await expect(lit(page).locator(".cover")).toBeFocused();
			await expect(lit(page)).toContainText("40C3: Opening Ceremony");
		});

		test("when only a field that is not searched matches", async ({ page }) => {
			await open(page, "?view=plan");
			await search(page).fill("not recorded");
			await expectReason(
				page,
				"Nothing in the fields you search, but 24 sessions match in another field.",
			);

			await main(page)
				.getByRole("button", { name: "Search every field" })
				.click();
			await expect(lit(page).first()).toBeVisible();
		});

		test("when the matches are in other rooms", async ({ page }) => {
			const reason = "None of the sessions that match is in the main halls.";
			await open(page, "?view=plan");
			await page.getByRole("checkbox", { name: /^Official/ }).uncheck();
			await expectReason(page, reason);
			await page.getByRole("checkbox", { name: /^Official/ }).check();
			await expect(main(page).getByText(reason)).toHaveCount(0);

			await search(page).fill("Hacking LLMs for Feminism");
			await expectReason(page, reason);
			await main(page)
				.getByRole("button", { name: "Show the list", exact: true })
				.click();
			await expect(viewButton(page, "List")).toHaveAttribute(
				"aria-pressed",
				"true",
			);
			await expect(titles(page)).toHaveText(["Hacking LLMs for Feminism"]);
			await expect(titles(page)).toBeFocused();
		});

		test("when the matches in other rooms are over", async ({ page }) => {
			await open(page, "?view=plan&day=1", {
				time: "2026-12-28T10:00:00+01:00",
			});
			await page.getByRole("checkbox", { name: /^Official/ }).uncheck();
			await expectReason(
				page,
				"None of the sessions that match is in the main halls.",
			);
			await main(page)
				.getByRole("button", { name: "Show the list with finished sessions" })
				.click();
			await expect(groupHeadings(page)).toHaveText(["Finished"]);
			await expect(titles(page).first()).toBeFocused();
		});

		test("when nothing saved is in the grid", async ({ page }) => {
			await open(page);
			await page
				.getByRole("button", { name: /^Save: Frikadellendiplom/ })
				.click();
			await viewButton(page, "Fahrplan").click();
			await page.getByRole("button", { name: "Saved 1" }).click();
			await expectReason(
				page,
				"None of the sessions that match is in the main halls.",
			);

			await main(page)
				.getByRole("button", { name: "Show the list", exact: true })
				.click();
			await page
				.getByRole("button", { name: /^Save: Frikadellendiplom/ })
				.click();
			await viewButton(page, "Fahrplan").click();
			await expectReason(page, "You have not saved any sessions on Day 1 yet.");
		});
	});

	test("in Saved outlines every session that is not saved", async ({
		page,
	}) => {
		await open(page, "?view=plan", { time: AFTERNOON });
		await page
			.getByRole("button", {
				name: "Save: Key Knowledge for Model Citizens (Lockpicking)",
			})
			.click();
		await page.getByRole("button", { name: "Saved 1" }).click();
		await expect
			.poll(() => lookOf(page, "They Can’t Stop the Signal"))
			.toBe("outline");
		expect(await lookOf(page, "Key Knowledge for Model Citizens")).toBe("full");
		expect(await lookOf(page, "Celestial navigation")).toBe("outline");
	});

	test("says in words which blocks are finished or do not match", async ({
		page,
	}) => {
		await open(page, "?view=plan", { time: AFTERNOON });
		await expect(block(page, "They Can’t Stop the Signal")).toContainText(
			"Finished",
		);
		await expect(block(page, "Community Accountability")).toContainText(
			"Does not match your search or filters",
		);
		const upcoming = block(page, "Key Knowledge for Model Citizens");
		await expect(upcoming).not.toContainText("Finished");
		await expect(upcoming).not.toContainText("Does not match");
	});

	test("opens a session from its block", async ({ page }) => {
		await open(page, "?view=plan");
		await expect(details(page)).toHaveCount(0);
		await block(page, "Notes from AI Hell")
			.getByRole("button", { name: "Notes from AI Hell", exact: true })
			.click();
		await expect(details(page).getByRole("heading", { level: 2 })).toHaveText(
			"Notes from AI Hell",
		);
		await details(page).getByRole("button", { name: "Close details" }).click();
		await expect(details(page)).toHaveCount(0);
	});

	test("marks only the open session's button as current", async ({ page }) => {
		await open(page, "?view=plan");
		const current = main(page).locator('[aria-current="true"]');
		await expect(current).toHaveCount(0);
		for (const title of ["Notes from AI Hell", "The big lobby hack?"]) {
			await block(page, title).getByRole("heading").getByRole("button").click();
			await expect(current).toHaveCount(1);
			await expect(current).toContainText(title);
		}
	});

	test("carries on past midnight", async ({ page }) => {
		await page.goto(`${DEBUG_URL}/?debug=midnight`);
		const mark = (time: string) =>
			scroller(page).getByText(time, { exact: true }).locator("..");
		await expect(mark("01:00")).toBeAttached();
		const eleven = (await box(mark("23:00"))).y;
		expect((await box(mark("00:00"))).y - eleven).toBeCloseTo(60 * 4, 0);
		expect((await box(mark("01:00"))).y - eleven).toBeCloseTo(120 * 4, 0);
		const night = await box(block(page, "Made-up night show"));
		const across = await box(block(page, "Made-up talk across midnight"));
		expect(night.y - across.y).toBeCloseTo(30 * 4, 0);
		await expect(jumpBar(page).getByRole("button")).toContainText([
			"23:00",
			"00:00",
			"01:00",
		]);
	});

	test("puts sessions that run at the same time in one hall side by side", async ({
		page,
	}) => {
		await page.goto(`${DEBUG_URL}/?debug=parallel`);
		const titles = [
			"Made-up overlapping talk",
			"Made-up second overlapping talk",
			"They Can’t Stop the Signal",
		];
		await expect(block(page, titles[0] as string)).toBeVisible();
		const boxes = await Promise.all(
			titles.map((title) => box(block(page, title))),
		);
		for (const [index, a] of boxes.entries()) {
			for (const b of boxes.slice(index + 1)) {
				const apart =
					a.x + a.width <= b.x + 1 ||
					b.x + b.width <= a.x + 1 ||
					a.y + a.height <= b.y + 1 ||
					b.y + b.height <= a.y + 1;
				expect(apart, JSON.stringify([a, b])).toBe(true);
			}
		}
		const hall = await box(
			main(page).getByRole("region", { name: "access", exact: true }),
		);
		for (const found of boxes) {
			expect(found.x).toBeGreaterThanOrEqual(hall.x - 1);
			expect(found.x + found.width).toBeLessThanOrEqual(
				hall.x + hall.width + 1,
			);
			expect(found.width).toBeLessThan(hall.width * 0.75);
		}
	});
});

test.describe("another day", () => {
	for (const view of ["table", "plan"]) {
		test(`leaves the open session open in the ${view} view`, async ({
			page,
		}) => {
			await open(page, `?view=${view}`, { payload: withSecondDay() });
			const title = "Securing Future Railway Radio";
			await main(page)
				.getByRole("button", { name: new RegExp(`^(Details: )?${title}`) })
				.click();
			const day = page
				.getByRole("group", { name: "Day" })
				.getByRole("button", { name: /^Day 2/ });
			await day.click();
			await expect(day).toHaveAttribute("aria-pressed", "true");
			await expect(details(page).getByRole("heading", { level: 2 })).toHaveText(
				new RegExp(`^${title}`),
			);
			await expect(main(page).locator('[aria-current="true"]')).toHaveCount(0);

			await details(page)
				.getByRole("button", { name: "Close details" })
				.click();
			await expect(details(page)).toHaveCount(0);
			await expect(day).toHaveAttribute("aria-pressed", "true");
		});
	}
});

test.describe("jump bar", () => {
	test("offers Now and each hour that has sessions, the first one marked", async ({
		page,
	}) => {
		await open(page);
		const headings = await groupHeadings(page).allTextContents();
		const hours = headings.slice(1).map((time) => `${time.slice(0, 2)}:00`);
		await expect(jumpBar(page).getByRole("button")).toHaveText([
			"Now",
			...new Set(hours),
		]);
		await expect(pressedJumps(page)).toHaveText(["Now"]);
	});

	test("jumps in the List, marks the label and moves focus to that place", async ({
		page,
	}) => {
		await open(page);
		await jumpButton(page, "15:00").click();
		await expect(pressedJumps(page)).toHaveText(["15:00"]);
		const group = main(page)
			.locator("section")
			.filter({ has: page.getByRole("heading", { name: /^15:/ }) })
			.first();
		const top = await fromTop(page, group);
		expect(Math.abs(top)).toBeLessThanOrEqual(2);
		await expect(
			group.getByRole("heading", { level: 3 }).first().getByRole("button"),
		).toBeFocused();

		await jumpButton(page, "Now").click();
		await expect(pressedJumps(page)).toHaveText(["Now"]);
		await expect
			.poll(() => scroller(page).evaluate((el) => el.scrollTop))
			.toBe(0);
	});

	test("keeps a label it cannot reach marked until the list is scrolled", async ({
		page,
	}) => {
		await open(page);
		const last = jumpBar(page).getByRole("button").last();
		const label = (await last.textContent()) as string;
		await last.click();
		await expect(pressedJumps(page)).toHaveText([label]);
		const heading = main(page)
			.getByRole("heading", {
				level: 2,
				name: new RegExp(`^${label.slice(0, 2)}:`),
			})
			.first();
		expect(await fromTop(page, heading)).toBeGreaterThan(100);

		await wheel(page, -5);
		await expect(pressedJumps(page)).not.toHaveText([label]);
		await expect(pressedJumps(page)).toHaveCount(1);
	});

	test("moves the mark while the List is scrolled", async ({ page }) => {
		await open(page);
		for (const hour of ["14", "17", "13"]) {
			const heading = main(page)
				.getByRole("heading", { level: 2, name: new RegExp(`^${hour}:`) })
				.first();
			await wheel(page, (await fromTop(page, heading)) + 1);
			await expect(pressedJumps(page)).toHaveText([`${hour}:00`]);
		}
	});

	test("starts again at the top after a view or day change", async ({
		page,
	}) => {
		await open(page, "", { payload: withSecondDay() });
		const scrollTop = () => scroller(page).evaluate((el) => el.scrollTop);
		const changes = [
			async () => {
				await viewButton(page, "Table").click();
				await viewButton(page, "List").click();
			},
			() =>
				page
					.getByRole("group", { name: "Day" })
					.getByRole("button", { name: /^Day 2/ })
					.click(),
		];
		for (const change of changes) {
			await jumpButton(page, "16:00").click();
			await expect(pressedJumps(page)).toHaveText(["16:00"]);
			expect(await scrollTop()).toBeGreaterThan(0);
			await change();
			await expect.poll(scrollTop).toBe(0);
			await expect(pressedJumps(page)).toHaveText([
				(await jumpBar(page).getByRole("button").first().textContent()) ?? "",
			]);
		}
	});

	test("jumps in the Table to the first row of the hour, below the headings", async ({
		page,
	}) => {
		await open(page, "?view=table");
		await expect(pressedJumps(page)).toHaveText(["Now"]);
		await jumpButton(page, "13:00").click();
		await expect(pressedJumps(page)).toHaveText(["13:00"]);
		const row = sessionRows(page)
			.filter({ has: page.getByRole("cell", { name: /^13:/ }) })
			.first();
		expect(await fromTop(page, row)).toBeCloseTo(38, -0.5);
		await expect(row.getByRole("button", { name: /^Details: / })).toBeFocused();

		const later = sessionRows(page)
			.filter({ has: page.getByRole("cell", { name: /^14:/ }) })
			.first();
		await wheel(page, (await fromTop(page, later)) - 38);
		await expect(pressedJumps(page)).toHaveText(["14:00"]);
	});

	test("jumps in the Fahrplan to an hour and to now", async ({ page }) => {
		await open(page, "?view=plan", { time: "2026-12-27T15:05:00+01:00" });
		const hours = Array.from({ length: 10 }, (_, i) => `${11 + i}:00`);
		await expect(jumpBar(page).getByRole("button")).toHaveText([
			"Now",
			...hours,
		]);
		const mark = (time: string) =>
			scroller(page).getByText(time, { exact: true }).locator("..");

		await jumpButton(page, "15:00").click();
		await expect(pressedJumps(page)).toHaveText(["15:00"]);
		expect(await fromTop(page, mark("15:00"))).toBeCloseTo(52, -0.5);
		await expect(page.locator(":focus")).toHaveAccessibleDescription(/^15:15,/);

		await jumpButton(page, "Now").click();
		await expect(pressedJumps(page)).toHaveText(["Now"]);
		expect(await fromTop(page, mark("15:05"))).toBeCloseTo(160, -0.5);

		await wheel(page, (await fromTop(page, mark("17:00"))) - 52);
		await expect(pressedJumps(page)).toHaveText(["17:00"]);
	});
});
