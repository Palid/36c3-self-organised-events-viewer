import type { ElementHandle, Locator, Page } from "@playwright/test";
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

const TALK = "The big lobby hack? EU Digital Omnibus targeting GDPR";
// Only the Fahrplan shows it, because it is held in German.
const GERMAN_TALK = "Bikesharing selber hacken";
const KEYS = ["Enter", "Space"] as const;

const idOf = (title: string): string => {
	const found = sample.sessions.find((session) =>
		session.title.startsWith(title),
	);
	if (!found) throw new Error(`The sample has no session “${title}”.`);
	return found.id;
};

const isPhone = ({ viewport }: { viewport: { width: number } | null }) =>
	(viewport?.width ?? 0) < 1080;
const isDesktop = ({ viewport }: { viewport: { width: number } | null }) =>
	!isPhone({ viewport });

const main = (page: Page) => page.getByRole("main");
const button = (within: Page | Locator, name: string | RegExp) =>
	within.getByRole("button", { name, exact: true });
const sessionButton = (page: Page, title: string) =>
	main(page).locator(`[data-session="${idOf(title)}"]`);
const sessionButtons = (page: Page) => main(page).locator("[data-session]");
const star = (page: Page, title: string) =>
	button(main(page), `Save: ${title}`);
const sidebar = (page: Page) =>
	page.getByRole("complementary", { name: "Day and filters" });
const searchBox = (page: Page) =>
	page.getByRole("searchbox", { name: /^Search sessions/ });
const scope = (page: Page) => button(page, /^In \d+ fields?$/);
const savedToggle = (page: Page) =>
	button(page, /^(Saved|Show saved only) \d+$/);
const theme = (page: Page) => button(page, "Switch between light and dark");
const day = (page: Page, index: number) =>
	button(page, new RegExp(`^Day ${index}`));
const jumpBar = (page: Page) =>
	page.getByRole("navigation", { name: "Jump to a time" });
const jump = (page: Page, name: string) => button(jumpBar(page), name);
const viewButton = (page: Page, name: string) =>
	button(page.getByRole("group", { name: "View" }), name);
const fieldsPanel = (page: Page) =>
	page.getByRole("dialog", { name: "Fields" });
const filtersSheet = (page: Page) =>
	page.getByRole("dialog", { name: "Filters" });
const filtersButton = (page: Page) => button(page, "Filters");
const showButton = (page: Page) =>
	button(filtersSheet(page), /^Show \d+ sessions?$/);
const skippedList = (page: Page) =>
	page.getByRole("dialog", { name: "Sessions that could not be read" });
const viewMenu = (page: Page) => button(page, "View");
const viewChoice = (page: Page, name: string) =>
	button(page, new RegExp(`^${name} `));
const details = (page: Page) =>
	page.getByLabel("Session details", { exact: true });
const detailsTitle = (page: Page, title: string) =>
	details(page).getByRole("heading", { level: 2, name: title });
const emptyHeading = (page: Page) =>
	main(page).getByRole("heading", { level: 2, name: /^Nothing here|is over$/ });

interface Stop {
	name: string;
	index: number;
	count: number;
	isSession: boolean;
	isDialog: boolean;
	isTarget: boolean;
	problems: string[];
}

// Runs in the page. Describes the control that has the focus, or gives null when the page itself has it.
function readStop(target: Node | null): Stop | null {
	const store = window as Window & {
		lastStop?: { element: Element; look: string };
	};
	const element = document.activeElement;
	if (!(element instanceof HTMLElement) || element === document.body) {
		return null;
	}
	const problems: string[] = [];

	const layer =
		[...document.querySelectorAll("dialog:modal")].at(-1) ?? document;
	const controls = [
		...layer.querySelectorAll<HTMLElement>("button, a[href], input"),
	].filter(
		(control) =>
			control.checkVisibility({ visibilityProperty: true }) &&
			// These two lie behind an open panel and only catch taps and clicks beside it.
			!/^Close the (view menu|field list)$/.test(control.ariaLabel ?? ""),
	);
	if (!layer.contains(element)) problems.push("outside the open dialog");

	const labels =
		element instanceof HTMLInputElement ? [...(element.labels ?? [])] : [];
	const name = (
		element.ariaLabel ??
		(labels.map((label) => label.textContent).join(" ") || element.textContent)
	)
		.replace(/\s+/g, " ")
		.trim();
	if (!name) problems.push("no name");

	const parentOf = (of: Element) => of.parentElement ?? document.body;
	const positioned = (of: Element): Element =>
		getComputedStyle(of).position === "static" && of !== document.body
			? positioned(parentOf(of))
			: of;
	const box = element.getBoundingClientRect();
	const middleX = (box.left + box.right) / 2;
	const middleY = (box.top + box.bottom) / 2;

	// The star and the link of a session lie above the button that covers its row.
	const area = element.matches(".cover") ? positioned(element) : element;
	const places = [0.25, 0.5, 0.75];
	const covering = places.flatMap((x) =>
		places.flatMap((y) => {
			const hit = document.elementFromPoint(
				box.left + box.width * x,
				box.top + box.height * y,
			);
			return hit && area.contains(hit) ? [] : [hit?.className ?? "the edge"];
		}),
	);
	if (covering.length) problems.push(`hidden by ${covering.join(", ")}`);

	const looks = (of: Element) => [
		{ style: getComputedStyle(of), around: of },
		{ style: getComputedStyle(of, "::after"), around: positioned(of) },
		// The search field draws its ring around the box it shares with other buttons.
		...[parentOf(of), parentOf(parentOf(of))].map((around) => ({
			style: getComputedStyle(around),
			around,
		})),
	];
	const lookOf = (of: Element) =>
		looks(of)
			.map(({ style }) => `${style.outline} ${style.outlineOffset}`)
			.join();
	const last = store.lastStop;
	if (last?.element.isConnected && last.element !== element) {
		if (lookOf(last.element) === last.look)
			problems.push("the last ring stays");
	}
	store.lastStop = { element, look: lookOf(element) };

	const ring = looks(element).find(
		({ style }) =>
			style.outlineStyle === "solid" &&
			Number.parseFloat(style.outlineWidth) >= 2,
	);
	if (ring) {
		const numbers = (colour: string) =>
			(colour.match(/[\d.]+/g) ?? []).map(Number);
		const light = (colour: string) => {
			const [r = 0, g = 0, b = 0] = numbers(colour).map((value) => {
				const part = value / 255;
				return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
		};
		const { style, around } = ring;
		const outer = around.getBoundingClientRect();
		const reach =
			Number.parseFloat(style.outlineOffset) +
			Number.parseFloat(style.outlineWidth) / 2;
		const clearSides = [
			[outer.left - reach, middleY],
			[outer.right + reach, middleY],
			[middleX, outer.top - reach],
			[middleX, outer.bottom + reach],
		].filter(([x = 0, y = 0]) => {
			const behind = document
				.elementsFromPoint(x, y)
				.map((one) => getComputedStyle(one).backgroundColor)
				.find((colour) => (numbers(colour)[3] ?? 1) === 1);
			if (!behind) return false;
			const [one, two] = [light(style.outlineColor), light(behind)];
			return Math.max(one, two) / Math.min(one, two) >= 3;
		});
		if (clearSides.length < 2) problems.push("the focus ring is hard to see");
	} else {
		problems.push("no focus ring");
	}

	return {
		name,
		index: controls.indexOf(element),
		count: controls.length,
		isSession: element.matches("[data-session]"),
		isDialog: element.matches("dialog:modal"),
		isTarget: element === target,
		problems,
	};
}

const onWebKit = (page: Page) =>
	page.context().browser()?.browserType().name() === "webkit";

// WebKit keeps plain Tab for text fields. With Alt it stops at every control.
async function tab(
	page: Page,
	{ back = false, target }: { back?: boolean; target?: ElementHandle } = {},
): Promise<Stop | null> {
	await page.keyboard.press(
		`${onWebKit(page) ? "Alt+" : ""}${back ? "Shift+" : ""}Tab`,
	);
	return page.evaluate(readStop, target ?? null);
}

const MOST_STOPS = 400;

async function tabTo(
	page: Page,
	target: Locator,
	{ back = false } = {},
): Promise<void> {
	await expect(target).toHaveCount(1);
	const handle = (await target.elementHandle()) as ElementHandle;
	let left = 0;
	for (let step = 0; step < MOST_STOPS; step++) {
		const stop = await tab(page, { back, target: handle });
		if (stop === null) {
			left++;
			expect(left, "times past the last control").toBeLessThan(3);
			continue;
		}
		if (stop.isDialog) continue;
		expect(stop.problems, stop.name).toEqual([]);
		expect(stop.index, `“${stop.name}” is a control`).toBeGreaterThan(-1);
		if (stop.isTarget) return;
	}
	throw new Error(`Tab does not reach ${target}.`);
}

async function expectGoodFocus(page: Page): Promise<void> {
	await expect
		.poll(async () => (await page.evaluate(readStop, null))?.problems)
		.toEqual([]);
}

async function expectFocus(target: Locator): Promise<void> {
	await expect(target).toBeFocused();
	await expectGoodFocus(target.page());
}

async function press(
	page: Page,
	target: Locator,
	key: string,
	options?: { back?: boolean },
): Promise<void> {
	await tabTo(page, target, options);
	await page.keyboard.press(key);
}

// From the page, through every control of the open layer in its order, and back to the page.
// Browsers also stop at an open dialog itself: WebKit always, Chromium when it scrolls.
async function walk(page: Page, { back = false } = {}): Promise<Stop[]> {
	for (let step = 0; step < MOST_STOPS; step++) {
		if ((await page.evaluate(readStop, null)) === null) break;
		await tab(page, { back: !back });
	}
	const stops: Stop[] = [];
	for (let step = 0; step < MOST_STOPS; step++) {
		const stop = await tab(page, { back });
		if (stop === null) break;
		if (!stop.isDialog) stops.push(stop);
	}
	expect(
		stops.flatMap(({ name, problems }) =>
			problems.map((problem) => `${name}: ${problem}`),
		),
	).toEqual([]);
	const order = stops.map(({ index }) => index);
	const count = stops[0]?.count ?? 0;
	expect(count, "controls").toBeGreaterThan(0);
	const all = Array.from({ length: count }, (_, index) => index);
	expect(order).toEqual(back ? all.reverse() : all);
	return stops;
}

async function walkBothWays(page: Page): Promise<Stop[]> {
	const html = page.locator("html");
	await page.emulateMedia({ colorScheme: "light" });
	await expect(html).toHaveAttribute("data-theme", "light");
	const stops = await walk(page);
	await page.emulateMedia({ colorScheme: "dark" });
	await expect(html).toHaveAttribute("data-theme", "dark");
	await walk(page, { back: true });
	return stops;
}

async function walkView(page: Page, names: string[]): Promise<void> {
	const stops = await walkBothWays(page);
	expect(stops.map(({ name }) => name)).toEqual(expect.arrayContaining(names));
	expect(stops.filter(({ isSession }) => isSession)).toHaveLength(
		await sessionButtons(page).count(),
	);
}

async function start(
	page: Page,
	search = "",
	scenario = "sample",
): Promise<void> {
	const time = scenario === "sample" ? "&now=2026-12-27T12:05" : "";
	await page.goto(`${DEBUG_URL}/?debug=${scenario}${time}${search}`);
	await expect(
		page.getByRole("heading", { level: 1, name: "Sessions" }),
	).toBeVisible();
}

// Walks press Tab a few hundred times.
test.describe.configure({ timeout: 120_000 });

test.beforeEach(async ({ page }) => {
	await mockSessions(page, {});
});

test.describe("every control can be reached and shows the focus", () => {
	const frame = ["Search sessions", "Saved 0", "Switch between light and dark"];
	const desktopNames = [
		...frame,
		"Day 1Sun 27",
		"Day 4Wed 30",
		"RoomAny",
		"Show finished",
		"Edit filters",
		"In 5 fields",
		"Now",
		"19:00",
		"List",
		"Table",
		"Fahrplan",
	];
	const desktopViews = [
		{ view: "list", names: ["Show 8 more on now", "Save"] },
		{ view: "table", names: ["Fields", "Title", "Save", "Close details"] },
		{ view: "plan", names: ["Save", "Close details"] },
	];

	test.describe("beside open details", () => {
		test.skip(isPhone, "desktop layout");

		for (const { view, names } of desktopViews) {
			test(`in the ${view} view, both ways and in both themes`, async ({
				page,
			}) => {
				await start(page, `&view=${view}&s=${idOf(TALK)}`);
				await expect(detailsTitle(page, TALK)).toBeVisible();

				await walkView(page, [
					...desktopNames,
					...names,
					`Save: ${TALK}`,
					`Open on the hub: ${TALK}`,
				]);
			});
		}

		test("with a notice, chosen filters and an open section", async ({
			page,
		}) => {
			await start(page, "", "partial");
			await press(page, button(sidebar(page), /^Room/), "Enter");
			await press(page, sidebar(page).getByRole("checkbox").last(), "Space");
			await expect(button(page, "Reset")).toBeVisible();

			await walkView(page, [
				"Find in room",
				"Reset",
				"3 could not be read",
				"Show which",
			]);
		});
	});

	test.describe("on the phone", () => {
		test.skip(isDesktop, "phone layout");

		for (const view of ["list", "table", "plan"]) {
			test(`in the ${view} view, both ways and in both themes`, async ({
				page,
			}) => {
				await start(page, `&view=${view}`);

				await walkView(page, [
					"Show saved only 0",
					"Switch between light and dark",
					"Day 1Sun 27",
					"Now",
					"19:00",
					"View",
					"Search sessions by title, speaker, room or topic",
					"Filters",
				]);
			});
		}

		test("in the same way in WebKit", async ({
			playwright,
			viewport,
			hasTouch,
		}) => {
			const browser = await playwright.webkit.launch();
			try {
				const context = await browser.newContext({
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
				await mockSessions(page, {});

				for (const view of ["list", "table", "plan"]) {
					await start(page, `&view=${view}`);
					await walkView(page, ["Show saved only 0", "View", "Filters"]);
				}

				const card = sessionButton(page, TALK);
				await press(page, card, "Enter");
				await expect(detailsTitle(page, TALK)).toBeVisible();
				await walkBothWays(page);
				await page.keyboard.press("Escape");
				await expect(details(page)).toBeHidden();
				await expectFocus(card);

				await press(page, filtersButton(page), "Space");
				await expect(filtersSheet(page)).toBeVisible();
				await walkBothWays(page);
				await press(page, button(filtersSheet(page), "Edit filters"), "Enter");
				await expect(fieldsPanel(page)).toBeVisible();
				await walkBothWays(page);
				await page.keyboard.press("Escape");
				await expect(fieldsPanel(page)).toBeHidden();
				await expectFocus(button(filtersSheet(page), "Edit filters"));
				await page.keyboard.press("Escape");
				await expect(filtersSheet(page)).toBeHidden();
				await expectFocus(filtersButton(page));

				await press(page, viewMenu(page), "Enter", { back: true });
				await press(page, viewChoice(page, "List"), "Enter");
				await expectFocus(viewMenu(page));
				expect(errors).toEqual([]);
			} finally {
				await browser.close();
			}
		});
	});
});

test.describe("keys", () => {
	for (const key of KEYS) {
		test(`${key} presses the buttons around the sessions`, async ({
			page,
			viewport,
		}) => {
			await start(page);
			const html = page.locator("html");
			const before = await html.getAttribute("data-theme");
			await press(page, theme(page), key);
			await expect(html).not.toHaveAttribute("data-theme", String(before));
			await expectFocus(theme(page));

			await press(page, savedToggle(page), key, { back: true });
			await expect(savedToggle(page)).toHaveAttribute("aria-pressed", "true");
			await expectFocus(savedToggle(page));
			await page.keyboard.press(key);
			await expect(savedToggle(page)).toHaveAttribute("aria-pressed", "false");

			await press(page, day(page, 3), key);
			await expect(day(page, 3)).toHaveAttribute("aria-pressed", "true");
			await expect(day(page, 1)).toHaveAttribute("aria-pressed", "false");
			await expectFocus(day(page, 3));
			await press(page, day(page, 1), key, { back: true });
			await expect(day(page, 1)).toHaveAttribute("aria-pressed", "true");

			if (isPhone({ viewport })) return;
			const section = button(sidebar(page), /^Room/);
			await press(page, section, key);
			await expect(section).toHaveAttribute("aria-expanded", "true");
			await expectFocus(section);
			await page.keyboard.press(key);
			await expect(section).toHaveAttribute("aria-expanded", "false");

			for (const name of ["Table", "Fahrplan", "List"]) {
				const choice = viewButton(page, name);
				await press(page, choice, key, { back: name === "List" });
				await expect(choice).toHaveAttribute("aria-pressed", "true");
				await expectFocus(choice);
			}
		});

		test(`${key} saves a session and takes it back`, async ({ page }) => {
			await start(page);
			await press(page, star(page, TALK), key);
			await expect(star(page, TALK)).toHaveAttribute("aria-pressed", "true");
			await expect(savedToggle(page)).toHaveAccessibleName(/ 1$/);
			await expectFocus(star(page, TALK));

			await page.keyboard.press(key);
			await expect(star(page, TALK)).toHaveAttribute("aria-pressed", "false");
			await expectFocus(star(page, TALK));
		});

		test(`${key} sorts the table and goes back to time order`, async ({
			page,
			viewport,
		}) => {
			test.skip(isPhone({ viewport }), "the phone has no table");
			await start(page, "&view=table");
			const heading = page.getByRole("columnheader", { name: "Title" });
			const sort = heading.getByRole("button");
			await press(page, sort, key);
			await expect(heading).toHaveAttribute("aria-sort", "ascending");
			await expectFocus(sort);
			await page.keyboard.press(key);
			await expect(heading).toHaveAttribute("aria-sort", "descending");

			const back = button(page, "Back to time order");
			await press(page, back, key, { back: true });
			await expect(back).toHaveCount(0);
			await expect(heading).not.toHaveAttribute("aria-sort", /ending$/);
			await expectFocus(button(page, "Fields"));
		});
	}

	for (const key of KEYS) {
		test(`${key} clears the search and returns to its field`, async ({
			page,
			viewport,
		}) => {
			await start(page);
			await tabTo(page, searchBox(page), { back: isPhone({ viewport }) });
			const clear = button(page, "Clear search");
			await expect(clear).toHaveCount(0);
			await page.keyboard.type("radio");
			await press(page, clear, key);

			await expect(searchBox(page)).toHaveValue("");
			await expect(clear).toHaveCount(0);
			await expectFocus(searchBox(page));
		});
	}

	test("Enter in the phone's search leaves the field and keeps the text", async ({
		page,
		viewport,
	}) => {
		test.skip(isDesktop({ viewport }), "phone layout");
		test.fixme(true, "waits for the review fixes");
		await start(page);
		await tabTo(page, searchBox(page), { back: true });
		await page.keyboard.type("radio");
		await page.keyboard.press("Enter");

		await expect(searchBox(page)).not.toBeFocused();
		await expect(searchBox(page)).toHaveValue("radio");
		expect((await tab(page))?.problems).toEqual([]);
	});

	test("Space ticks the boxes, and the arrows leave them alone", async ({
		page,
		viewport,
	}) => {
		await start(page);
		let filters = sidebar(page);
		if (isPhone({ viewport })) {
			await press(page, filtersButton(page), "Enter", { back: true });
			filters = filtersSheet(page);
		}
		for (const name of [/^German/, /^Assembly/, /^Show finished/]) {
			const box = filters.getByRole("checkbox", { name });
			await tabTo(page, box);
			const ticked = await box.isChecked();
			await page.keyboard.press("ArrowDown");
			await expectFocus(box);
			await expect(box).toBeChecked({ checked: ticked });
			await page.keyboard.press("Space");
			await expect(box).toBeChecked({ checked: !ticked });
			await expectFocus(box);
		}
	});

	test("the arrows move in the search text and scroll the sessions", async ({
		page,
		viewport,
	}) => {
		await start(page);
		const box = searchBox(page);
		await tabTo(page, box, { back: isPhone({ viewport }) });
		await page.keyboard.type("Fahrpan");
		await page.keyboard.press("ArrowLeft");
		await page.keyboard.press("ArrowLeft");
		await page.keyboard.type("l");
		await expect(box).toHaveValue("Fahrplan");
		await page.keyboard.press("ControlOrMeta+a");
		await page.keyboard.press("Delete");
		await expect(box).toHaveValue("");
		await expectFocus(box);

		const row = sessionButton(page, TALK);
		await tabTo(page, row);
		const top = async () => (await row.boundingBox())?.y ?? 0;
		const before = await top();
		await page.keyboard.press("ArrowDown");
		await expect.poll(top).toBeLessThan(before);
		await expect(row).toBeFocused();
	});
});

test.describe("details beside the sessions", () => {
	test.skip(isPhone, "desktop layout");

	for (const { view, closes } of [
		{ view: "list", closes: false },
		{ view: "table", closes: true },
		{ view: "plan", closes: true },
	]) {
		test(`open and close from the ${view} view`, async ({ page }) => {
			await start(page, `&view=${view}`);
			const row = sessionButton(page, TALK);
			await tabTo(page, row);
			await expect(row).not.toHaveAttribute("aria-current");

			for (const key of KEYS) {
				await page.keyboard.press(key);
				await expectFocus(detailsTitle(page, TALK));
				await expect(row).toHaveAttribute("aria-current", "true");

				await page.keyboard.press("Escape");
				await expect(details(page)).toBeVisible({ visible: !closes });
				await expectFocus(row);
			}

			if (closes) {
				await expect(row).not.toHaveAttribute("aria-current");
				for (const key of KEYS) {
					await page.keyboard.press("Enter");
					await expectFocus(detailsTitle(page, TALK));
					await press(page, button(details(page), "Close details"), key, {
						back: true,
					});
					await expect(details(page)).toBeHidden();
					await expectFocus(row);
				}
			}
		});

		test(`lead on to the next session in the ${view} view`, async ({
			page,
		}) => {
			await start(page, `&view=${view}`);
			await press(page, sessionButton(page, TALK), "Enter");
			await expectFocus(detailsTitle(page, TALK));
			const save = button(details(page), /^Saved?$/);
			await press(page, save, "Space", { back: true });
			await expect(save).toHaveText("Saved");
			await expectFocus(save);

			const next = details(page).getByRole("button", {
				name: "Celestial navigation with lots of math",
			});
			await press(page, next, "Enter");
			const title = "Celestial navigation with lots of math";
			await expectFocus(detailsTitle(page, title));

			await page.keyboard.press("Escape");
			await expectFocus(sessionButton(page, title));
		});
	}

	test("Back returns to the row", async ({ page }) => {
		await start(page, "&view=table");
		const row = sessionButton(page, TALK);
		await press(page, row, "Enter");
		await expectFocus(detailsTitle(page, TALK));

		await page.goBack();

		await expect(details(page)).toBeHidden();
		await expectFocus(row);
	});

	test("close onto the row when a link opened them", async ({ page }) => {
		await start(page, `&view=table&s=${idOf(TALK)}`);
		await press(page, button(details(page), "Close details"), "Enter", {
			back: true,
		});
		await expect(details(page)).toBeHidden();
		await expectFocus(sessionButton(page, TALK));
	});

	test("stay open when Escape closes the Fields panel over them", async ({
		page,
	}) => {
		await start(page, `&view=table&s=${idOf(TALK)}`);
		const opener = button(page, "Fields");
		await press(page, opener, "Enter");
		await expect(fieldsPanel(page)).toBeVisible();

		await page.keyboard.press("Escape");

		await expect(fieldsPanel(page)).toBeHidden();
		await expect(details(page)).toBeVisible();
		await expectFocus(opener);
	});

	test("Escape moves on when filters hide the open session's row", async ({
		page,
	}) => {
		await start(page, `&view=table&s=${idOf(GERMAN_TALK)}`);
		await expect(sessionButton(page, GERMAN_TALK)).toHaveCount(0);
		await tabTo(page, button(details(page), "Save"), { back: true });

		await page.keyboard.press("Escape");

		await expect(details(page)).toBeHidden();
		await expectFocus(page.getByRole("table").getByRole("button").first());
	});
});

test.describe("jump labels", () => {
	for (const view of ["list", "table", "plan"]) {
		test(`lead to the sessions of that hour in the ${view} view`, async ({
			page,
			viewport,
		}) => {
			await start(page, `&view=${view}`);
			const label = jump(page, "14:00");
			for (const key of KEYS) {
				await press(page, label, key, { back: key === "Space" });

				await expect(label).toHaveAttribute("aria-pressed", "true");
				await expect(jump(page, "Now")).toHaveAttribute(
					"aria-pressed",
					"false",
				);
				const focused = main(page).locator(":focus");
				await expect(focused).toHaveCount(1);
				if (view === "plan" && isDesktop({ viewport })) {
					await expect(focused).toHaveAccessibleDescription(/^14:20,/);
				} else {
					await expect(
						main(page).locator('[data-j="14:00"]').first(),
					).toContainText((await focused.textContent()) ?? "");
				}
				await expect(focused).toHaveAttribute("data-session", /./);
				await expectFocus(focused);
			}

			await page.keyboard.press("Enter");
			await expect(details(page)).toBeVisible();
		});
	}
});

test.describe("a control that goes away hands the focus on", () => {
	test("the star of a session that leaves Saved", async ({
		page,
		viewport,
	}) => {
		await start(page);
		const kept = [
			TALK,
			"Securing Future Railway Radio – What we can learn from GSM-R",
			"Reclaiming handwriting: from AI politics to Calligraphy Hacking and Humanities Maker Labs",
		] as const;
		for (const title of kept) await press(page, star(page, title), "Enter");
		await press(page, savedToggle(page), "Enter", {
			back: isDesktop({ viewport }),
		});
		await expect(sessionButtons(page)).toHaveCount(3);

		await press(page, star(page, kept[1]), "Enter");
		await expect(sessionButtons(page)).toHaveCount(2);
		await expectFocus(star(page, kept[2]));
		await page.keyboard.press("Space");
		await expect(sessionButtons(page)).toHaveCount(1);
		await expectFocus(star(page, kept[0]));
		await page.keyboard.press("Enter");
		await expect(sessionButtons(page)).toHaveCount(0);
		await expectFocus(savedToggle(page));
	});

	for (const key of KEYS) {
		test(`the button that shows the rest of On now, with ${key}`, async ({
			page,
		}) => {
			await start(page);
			const more = button(main(page), /^Show \d+ more on now$/);
			const shown = await main(page)
				.locator("section")
				.first()
				.locator("[data-session]")
				.count();
			await press(page, more, key);

			await expect(more).toHaveCount(0);
			await expectFocus(sessionButtons(page).nth(shown));
		});
	}

	test("Reset beside the filters", async ({ page, viewport }) => {
		await start(page);
		if (isPhone({ viewport })) {
			await press(page, filtersButton(page), "Enter", { back: true });
			const sheet = filtersSheet(page);
			await press(
				page,
				sheet.getByRole("checkbox", { name: /^German/ }),
				"Space",
			);
			const reset = button(sheet, "Reset filters");
			await press(page, reset, "Enter", { back: true });
			await expect(reset).toHaveCount(0);
			await expectFocus(sheet.getByRole("heading", { name: "Filters" }));
			return;
		}
		await press(
			page,
			sidebar(page).getByRole("checkbox", { name: /^German/ }),
			"Space",
		);
		const reset = button(sidebar(page), "Reset");
		await press(page, reset, "Enter");
		await expect(reset).toHaveCount(0);
		await expectFocus(button(sidebar(page), "Edit filters"));
	});

	test("an unticked option without sessions", async ({ page, viewport }) => {
		test.skip(isPhone({ viewport }), "the days lie behind the phone's filters");
		await start(page);
		const filters = sidebar(page);
		const section = button(filters, /^Room/);
		const option = (name: string) =>
			filters.getByRole("checkbox", { name: new RegExp(`^${name}`) });
		await press(page, section, "Enter");
		for (const room of ["access", "fork", "modify"]) {
			await press(page, option(room), "Space");
		}
		await press(page, day(page, 2), "Enter", { back: true });

		await press(page, option("fork"), "Space");
		await expect(option("fork")).toHaveCount(0);
		await expectFocus(option("modify"));
		await page.keyboard.press("Space");
		await expect(option("modify")).toHaveCount(0);
		await expectFocus(option("access"));
		await page.keyboard.press("Space");
		await expect(option("access")).toHaveCount(0);
		await expectFocus(section);
	});
});

test.describe("messages lead back to the sessions", () => {
	const search = async (page: Page, text: string, phone: boolean) => {
		await tabTo(page, searchBox(page), { back: phone });
		await page.keyboard.type(text);
	};

	for (const { name, text, action } of [
		{
			name: "Show them, with nothing else on screen",
			text: "Bikesharing",
			action: "Show them",
		},
		{
			name: "Search every field",
			text: "self-organized",
			action: "Search every field",
		},
		{
			name: "Show all sessions after a search",
			text: "zeppelin",
			action: "Show all sessions",
		},
	]) {
		test(name, async ({ page, viewport }) => {
			const phone = isPhone({ viewport });
			await start(page);
			await search(page, text, phone);
			await expect(emptyHeading(page)).toBeVisible();

			await press(page, button(main(page), action), "Enter", { back: phone });

			await expect(emptyHeading(page)).toHaveCount(0);
			await expectFocus(sessionButtons(page).first());
		});
	}

	test("Show them, below other results", async ({ page, viewport }) => {
		const phone = isPhone({ viewport });
		await start(page);
		await search(page, "hacking", phone);
		const more = button(main(page), "Show them");
		await expect(more).toBeVisible();
		const ids = () =>
			sessionButtons(page).evaluateAll((all) =>
				all.map((one) => one.getAttribute("data-session")),
			);
		const before = await ids();
		await press(page, more, "Space", { back: phone });

		await expect(more).toHaveCount(0);
		const revealed = (await ids()).find((id) => !before.includes(id));
		await expectFocus(main(page).locator(`[data-session="${revealed}"]`));
	});

	test("Show all sessions with nothing saved", async ({ page }) => {
		await start(page);
		await press(page, savedToggle(page), "Enter");
		await press(page, button(main(page), "Show all sessions"), "Enter");

		await expect(savedToggle(page)).toHaveAttribute("aria-pressed", "false");
		await expectFocus(sessionButtons(page).first());
	});

	test("Go to Day 1, then Show finished sessions", async ({ page }) => {
		await start(page, "", "empty-day");
		await press(page, button(main(page), "Go to Day 1"), "Enter");
		const finished = button(main(page), "Show finished sessions");
		await expectFocus(finished);
		await page.keyboard.press("Space");

		await expect(emptyHeading(page)).toHaveCount(0);
		await expectFocus(sessionButtons(page).first());
	});

	test("Show the list and Show the main halls", async ({ page, viewport }) => {
		const halls = ["access", "distribute", "fork", "inspect", "modify"];
		const later = (index: number, inHalls: boolean) =>
			sample.sessions
				.filter(
					({ room }) =>
						room !== "Hexenhaus" && halls.includes(room) === inHalls,
				)
				.map((session) => ({
					...session,
					id: `${session.id}-${index}`,
					day: index,
					start: session.start.replace("12-27", `12-${26 + index}`),
				}));
		await page.unroute("**/api/sessions");
		await mockSessions(page, {
			...sample,
			sessions: [...sample.sessions, ...later(2, false), ...later(3, true)],
		});
		await fixClock(page, NOON);
		await openApp(page, "?view=plan&day=2");
		await press(page, button(main(page), "Show the list"), "Enter");
		await expect(emptyHeading(page)).toHaveCount(0);
		await expectFocus(sessionButtons(page).first());

		if (isPhone({ viewport })) return;
		await press(page, day(page, 1), "Enter", { back: true });
		await press(page, button(sidebar(page), /^Room/), "Enter");
		await press(
			page,
			sidebar(page).getByRole("checkbox", { name: /^Hexenhaus/ }),
			"Space",
		);
		await press(page, day(page, 3), "Enter", { back: true });
		await press(page, viewButton(page, "Fahrplan"), "Enter");
		await press(page, button(main(page), "Show the main halls"), "Enter");
		await expect(emptyHeading(page)).toHaveCount(0);
		await expectFocus(sessionButtons(page).first());
	});
});

test.describe("Try again", () => {
	const hold = async (page: Page) => {
		let release = () => {};
		const released = new Promise<void>((resolve) => {
			release = resolve;
		});
		let requests = 0;
		await page.unroute("**/api/sessions");
		await page.route("**/api/sessions", async (route) => {
			requests++;
			await released;
			await route.fulfill({
				json: sample,
				headers: {
					date: new Date(NOON).toUTCString(),
					"x-generated-at": NOON,
				},
			});
		});
		return { release, requests: () => requests };
	};

	test("on the failed screen keeps the focus while it works", async ({
		page,
	}) => {
		const answer = await hold(page);
		await start(page, "", "failed");
		await press(page, button(main(page), "Try again"), "Enter");

		const working = button(main(page), "Loading sessions");
		await expect(working).toHaveAttribute("aria-disabled", "true");
		await expectFocus(working);
		await page.keyboard.press("Enter");
		await page.keyboard.press("Space");
		await expectFocus(working);

		answer.release();
		await expect(working).toHaveCount(0);
		await expectFocus(sessionButtons(page).first());
		expect(answer.requests()).toBe(1);
	});

	test("in the notice keeps the focus and hands it to the sessions", async ({
		page,
	}) => {
		const answer = await hold(page);
		await start(page, "", "offline");
		const notice = page.getByRole("status").filter({ hasText: "offline" });
		await press(page, button(notice, "Try again"), "Enter");

		const working = button(notice, "Loading sessions");
		await expect(working).toHaveAttribute("aria-disabled", "true");
		await expectFocus(working);
		await page.keyboard.press("Space");

		answer.release();
		await expect(notice).toHaveCount(0);
		await expectFocus(sessionButtons(page).first());
		expect(answer.requests()).toBe(1);
	});
});

test.describe("when the clock moves on", () => {
	const LATER = "2026-12-27T12:11:00+01:00";

	const open = async (page: Page, search = "") => {
		await page.unroute("**/api/sessions");
		await mockSessions(page, sample);
		await fixClock(page, NOON);
		await openApp(page, search);
		await expect(sessionButton(page, TALK)).toBeVisible();
	};
	const moveOn = async (page: Page) => {
		await fixClock(page, LATER);
		await page.evaluate(() =>
			document.dispatchEvent(new Event("visibilitychange")),
		);
	};

	for (const { name, find } of [
		{ name: "button", find: sessionButton },
		{ name: "star", find: star },
	]) {
		test(`the ${name} of a session that starts keeps the focus`, async ({
			page,
		}) => {
			test.fixme(true, "waits for the review fixes");
			await open(page);
			const control = find(page, TALK);
			await tabTo(page, control);

			await moveOn(page);

			await expect(
				main(page)
					.locator("section")
					.first()
					.getByRole("button", { name: TALK, exact: true }),
			).toHaveCount(1);
			await expect(control).toBeFocused();
		});
	}

	test("a session that ends hands the focus to a neighbour", async ({
		page,
	}) => {
		test.fixme(true, "waits for the review fixes");
		await open(page, "?view=table");
		const ending = idOf("Nomi and Co");
		const ids = await sessionButtons(page).evaluateAll((all) =>
			all.map((one) => one.getAttribute("data-session")),
		);
		const at = ids.indexOf(ending);
		const row = main(page).locator(`[data-session="${ending}"]`);
		await tabTo(page, row);

		await moveOn(page);

		await expect(row).toHaveCount(0);
		await expect
			.poll(async () => {
				const focused = page.locator(":focus");
				if ((await focused.count()) === 0) return null;
				return focused.getAttribute("data-session");
			})
			.toMatch(/./);
		const next = await page.locator(":focus").getAttribute("data-session");
		expect([ids[at - 1], ids[at + 1]]).toContain(next);
	});
});

test.describe("list of unreadable sessions", () => {
	test("holds the focus and returns it to its opener", async ({
		page,
		viewport,
	}) => {
		await start(page, "", "partial");
		const list = skippedList(page);
		const close = button(list, "Close");
		const notice = button(page, "Show which");
		await press(page, notice, "Enter");
		await expectFocus(close);
		await walkBothWays(page);
		await press(page, close, "Enter");
		await expect(list).toBeHidden();
		await expectFocus(notice);

		await page.keyboard.press("Space");
		await expectFocus(close);
		await page.keyboard.press("Escape");
		await expect(list).toBeHidden();
		await expectFocus(notice);

		if (isPhone({ viewport })) {
			await press(page, filtersButton(page), "Enter", { back: true });
		}
		const footer = button(page, "3 could not be read");
		await press(page, footer, "Enter", { back: isDesktop({ viewport }) });
		await expectFocus(close);
		await page.keyboard.press("Escape");
		await expect(list).toBeHidden();
		await expectFocus(footer);

		if (isPhone({ viewport })) {
			await page.keyboard.press("Enter");
			await expectFocus(close);
			await page.goBack();
			await expect(list).toBeHidden();
			await expect(filtersSheet(page)).toBeVisible();
			await expectFocus(footer);
		}
	});
});

test.describe("Fields panel beside the sessions", () => {
	test.skip(isPhone, "desktop layout");

	const openers = [
		{
			name: "Edit filters",
			find: (page: Page) => button(page, "Edit filters"),
		},
		{ name: "the search scope", find: scope },
		{ name: "Fields", find: (page: Page) => button(page, "Fields") },
	];
	const firstSwitch = (page: Page) =>
		fieldsPanel(page).getByRole("checkbox").first();

	for (const { name, find } of openers) {
		test(`opens from ${name} and gives the focus back`, async ({ page }) => {
			await start(page, "&view=table");
			const opener = find(page);
			await tabTo(page, opener);
			await expect(opener).toHaveAttribute("aria-expanded", "false");

			for (const key of KEYS) {
				await page.keyboard.press(key);
				await expect(opener).toHaveAttribute("aria-expanded", "true");
				await expectFocus(firstSwitch(page));

				await page.keyboard.press("Escape");
				await expect(fieldsPanel(page)).toBeHidden();
				await expect(opener).toHaveAttribute("aria-expanded", "false");
				await expectFocus(opener);
			}
		});
	}

	for (const back of [false, true]) {
		test(`closes when ${back ? "Shift+Tab" : "Tab"} leaves it`, async ({
			page,
		}) => {
			await start(page, "&view=table");
			await press(page, scope(page), "Enter");
			await expectFocus(firstSwitch(page));
			const last = fieldsPanel(page).getByRole("button").last();
			if (!back) await tabTo(page, last);
			const stop = await tab(page, { back });

			expect(stop?.problems, stop?.name).toEqual([]);
			await expect(fieldsPanel(page)).toBeHidden();
			await expect(scope(page)).toHaveAttribute("aria-expanded", "false");
			await expectFocus(
				back
					? viewButton(page, "Fahrplan")
					: page.getByRole("table").getByRole("button").first(),
			);
		});
	}
});

test.describe("switches in the Fields panel", () => {
	for (const { use, matches, reason, onPhone } of [
		{
			use: "Search in Title",
			matches: /^Search in /,
			reason: "Search needs at least one field.",
			onPhone: true,
		},
		{
			use: "Title as a table column",
			matches: / as a table column$/,
			reason: "The table needs at least one column.",
			onPhone: false,
		},
	]) {
		test(`${use} stays on as the last one and says why`, async ({
			page,
			viewport,
		}) => {
			const phone = isPhone({ viewport });
			test.skip(phone && !onPhone, "the phone has no table");
			await page.emulateMedia({ colorScheme: phone ? "light" : "dark" });
			await start(page, "&view=table");
			if (phone) {
				await press(page, filtersButton(page), "Enter", { back: true });
			}
			await press(page, button(page, "Edit filters"), "Enter");
			const panel = fieldsPanel(page);
			await expect(panel).toBeVisible();
			const others = panel
				.getByRole("checkbox", { name: matches, checked: true })
				.and(panel.locator(`:not([aria-label="${use}"])`));
			while ((await others.count()) > 0) {
				await press(page, others.first(), "Space");
			}

			const last = panel.getByRole("checkbox", { name: use, exact: true });
			await tabTo(page, last, { back: true });
			await expect(last).toHaveAttribute("aria-disabled", "true");
			await expect(last).toHaveAccessibleDescription(reason);
			await page.keyboard.press("Space");
			await expect(last).toBeChecked();
			await expectFocus(last);

			const reset = button(panel, "Reset");
			await press(page, reset, "Enter");
			await expect(reset).toHaveCount(0);
			await expectFocus(panel.getByRole("checkbox").first());
			await expect(last).not.toHaveAttribute("aria-disabled");
		});
	}
});

test.describe("on the phone", () => {
	test.skip(isDesktop, "phone layout");

	const ways = [
		{ way: "the button", leave: null },
		{ way: "Escape", leave: (page: Page) => page.keyboard.press("Escape") },
		{ way: "Back", leave: (page: Page) => page.goBack() },
	];

	for (const { way, leave } of ways) {
		test(`the details hold the focus and give it back after ${way}`, async ({
			page,
		}) => {
			for (const view of ["list", "table", "plan"]) {
				await start(page, `&view=${view}`);
				const card = sessionButton(page, TALK);
				await press(page, card, way === "Escape" ? "Space" : "Enter");
				await expect(details(page)).toBeVisible();
				await expectGoodFocus(page);
				await walkBothWays(page);

				if (leave) await leave(page);
				else await press(page, button(details(page), "All sessions"), "Enter");

				await expect(details(page)).toBeHidden();
				await expectFocus(card);
			}
		});

		test(`the filters hold the focus and give it back after ${way}`, async ({
			page,
		}) => {
			await start(page);
			const opener = filtersButton(page);
			await press(page, opener, way === "Escape" ? "Space" : "Enter", {
				back: true,
			});
			await expect(filtersSheet(page)).toBeVisible();
			await expectGoodFocus(page);
			await walkBothWays(page);

			if (leave) await leave(page);
			else await press(page, showButton(page), "Enter");

			await expect(filtersSheet(page)).toBeHidden();
			await expectFocus(opener);
		});

		test(`the Fields screen closes alone after ${way}`, async ({ page }) => {
			await start(page);
			await press(page, filtersButton(page), "Enter", { back: true });
			const opener = button(filtersSheet(page), "Edit filters");
			await tabTo(page, opener);
			await expect(opener).toHaveAttribute("aria-expanded", "false");
			await page.keyboard.press("Enter");
			await expect(fieldsPanel(page)).toBeVisible();
			await expect(opener).toHaveAttribute("aria-expanded", "true");
			await walkBothWays(page);

			if (leave) await leave(page);
			else await press(page, button(fieldsPanel(page), "Close"), "Enter");

			await expect(fieldsPanel(page)).toBeHidden();
			await expect(filtersSheet(page)).toBeVisible();
			await expect(opener).toHaveAttribute("aria-expanded", "false");
			await expectFocus(opener);
		});
	}

	test("the details show the focus when they have it themselves", async ({
		page,
	}) => {
		test.fixme(true, "the ring of the full-screen dialog lies off screen");
		await start(page, `&s=${idOf(TALK)}`);
		await expect(details(page)).toBeVisible();
		const problems: string[] = [];
		for (let step = 0; step < 20; step++) {
			const stop = await tab(page);
			if (stop?.isDialog) problems.push(...stop.problems);
		}
		expect(problems).toEqual([]);
	});

	test("details from a link give the focus to the session", async ({
		page,
	}) => {
		await start(page, `&s=${idOf(TALK)}`);
		await expect(details(page)).toBeVisible();
		await expectGoodFocus(page);

		await page.keyboard.press("Escape");

		await expect(details(page)).toBeHidden();
		await expectFocus(sessionButton(page, TALK));
	});

	test("details from a link to a hidden session give the focus to the list", async ({
		page,
	}) => {
		await start(page, `&s=${idOf(GERMAN_TALK)}`);
		await expect(details(page)).toBeVisible();

		await page.keyboard.press("Escape");

		await expect(details(page)).toBeHidden();
		await expect(main(page)).toBeFocused();
		await tab(page);
		await expectFocus(sessionButtons(page).first());
	});

	test("filters that a reload brings back give the focus to Filters", async ({
		page,
	}) => {
		await start(page);
		await press(page, filtersButton(page), "Enter", { back: true });
		await expect(filtersSheet(page)).toBeVisible();
		await page.reload();
		await expect(filtersSheet(page)).toBeVisible();

		await press(page, showButton(page), "Enter");

		await expect(filtersSheet(page)).toBeHidden();
		await expectFocus(filtersButton(page));
	});

	test("the View menu changes the view and closes when the focus leaves", async ({
		page,
	}) => {
		await start(page);
		const opener = viewMenu(page);
		const choices = ["List", "Condensed", "Fahrplan"];
		const lastJump = jumpBar(page).getByRole("button").last();
		await tabTo(page, opener);

		for (const key of KEYS) {
			await page.keyboard.press(key);
			await expect(opener).toHaveAttribute("aria-expanded", "true");
			for (const name of choices) {
				expect((await tab(page))?.problems).toEqual([]);
				await expect(viewChoice(page, name)).toBeFocused();
			}
			await expect(viewChoice(page, "List")).toHaveAttribute(
				"aria-pressed",
				"true",
			);
			await page.keyboard.press("Escape");
			await expect(opener).toHaveAttribute("aria-expanded", "false");
			await expectFocus(opener);
		}

		await page.keyboard.press("Enter");
		await tabTo(page, viewChoice(page, "Fahrplan"));
		await tab(page);
		await expect(opener).toHaveAttribute("aria-expanded", "false");
		await expectFocus(sessionButtons(page).first());

		await press(page, opener, "Enter", { back: true });
		await expect(opener).toHaveAttribute("aria-expanded", "true");
		await tab(page, { back: true });
		await expect(opener).toHaveAttribute("aria-expanded", "false");
		await expectFocus(lastJump);

		for (const [key, name] of [
			["Enter", "Condensed"],
			["Space", "Fahrplan"],
		] as const) {
			await press(page, opener, "Enter", { back: name === "Fahrplan" });
			await press(page, viewChoice(page, name), key);
			await expect(opener).toHaveAttribute("aria-expanded", "false");
			await expectFocus(opener);
		}
	});

	test("Escape closes one layer at a time", async ({ page }) => {
		await start(page, "", "partial");
		await press(page, filtersButton(page), "Enter", { back: true });
		await press(page, button(filtersSheet(page), "Edit filters"), "Enter");
		await expect(fieldsPanel(page)).toBeVisible();

		await page.keyboard.press("Escape");
		await expect(fieldsPanel(page)).toBeHidden();
		await expect(filtersSheet(page)).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(filtersSheet(page)).toBeHidden();
		await expectFocus(filtersButton(page));
	});
});
