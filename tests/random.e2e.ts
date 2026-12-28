import { type Locator, type Page, webkit } from "@playwright/test";
import { batch } from "@preact/signals";
import type { Payload } from "../src/core/types";
import { reviveSchedule } from "../src/core/wire";
import { applyScenario, SCENARIOS } from "../src/debug/scenarios";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import { parseSettings, SETTINGS_KEY } from "../src/state/settings";
import {
	applySettings,
	current,
	currentSettings,
	day,
	layout,
	now,
	savedOnly,
	savedSessions,
	schedule,
	searchText,
	selectedId,
	shownCount,
	timeline,
	view,
} from "../src/state/store";
import { parseUrl } from "../src/state/url";
import {
	test as base,
	DEBUG_URL,
	expect,
	fixClock,
	mockSessions,
	NOON,
} from "./support/app";

const STEPS = 150;
const START = currentSettings();
const SETTLE_LIMIT = 10_000;
const CLICK_LIMIT = 20_000;

const WALKS = [
	{ scenario: "sample", seed: 1 },
	{ scenario: "partial", seed: 2 },
	{ scenario: "midnight", seed: 3 },
	{ scenario: "parallel", seed: 4 },
	{ scenario: "empty-day", seed: 5 },
	{ scenario: "offline", seed: 6 },
];

const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1200, height: 780 };
const DESKTOP = { width: 1440, height: 1000 };

const TEXTS = [
	"",
	"a",
	"ch",
	"hack",
	"c3 talk",
	"zzzz",
	"  ",
	"ß",
	"İ",
	"🦊",
	"نص",
	"%",
	"%zz",
	"+",
	"#",
	"\\",
	"(",
	"&s=x",
	"<b>",
	'"',
];

const test = base.extend<{ inWebKit: boolean }>({
	inWebKit: [false, { option: true }],
	context: async (
		{ context, inWebKit, viewport, hasTouch, deviceScaleFactor },
		use,
	) => {
		if (!inWebKit) return use(context);
		const browser = await webkit.launch();
		await use(
			await browser.newContext({
				viewport,
				hasTouch,
				deviceScaleFactor: deviceScaleFactor ?? 1,
				serviceWorkers: "block",
			}),
		);
		await browser.close();
	},
});

// Mulberry32: small, and the same numbers for the same seed on every machine.
function seededRandom(seed: string) {
	let state = 0;
	for (const letter of seed) {
		state = (Math.imul(state, 31) + letter.charCodeAt(0)) | 0;
	}
	const next = () => {
		state = (state + 0x6d2b79f5) | 0;
		let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
	};
	return {
		next,
		pick: <T>(items: readonly T[]): T =>
			items[Math.floor(next() * items.length)] as T,
	};
}

type Random = ReturnType<typeof seededRandom>;

const controls = (page: Page): Locator =>
	(["link", "checkbox", "switch", "searchbox"] as const).reduce(
		(found, role) => found.or(page.getByRole(role)),
		page.getByRole("button"),
	);

const visibleControls = (page: Page) =>
	controls(page).evaluateAll((elements) => {
		const modal = document.elementFromPoint(1, 1)?.closest("dialog:modal");
		return elements.flatMap((element, index) => {
			const leaves = element instanceof HTMLAnchorElement;
			if (leaves || (modal && !modal.contains(element))) return [];
			const region = element.closest(
				"dialog, nav, fieldset, aside, search, header, article, tbody, main",
			);
			const text =
				element.getAttribute("aria-label") ??
				element.closest("label")?.textContent ??
				element.textContent;
			return {
				index,
				field: element.matches("input[type=search]"),
				tick: element.matches("input[type=checkbox]"),
				region: `${region?.tagName} ${region?.getAttribute("aria-label")}`,
				name: text.replace(/\s+/g, " ").trim(),
				tabStop: element instanceof HTMLElement && element.tabIndex >= 0,
				blocked: element.getAttribute("aria-disabled") === "true",
			};
		});
	});

type Control = Awaited<ReturnType<typeof visibleControls>>[number];

function pickControl(random: Random, found: Control[]): Control {
	// By region first, or the hundreds of session rows would take nearly every turn.
	const region = random.pick([...new Set(found.map((c) => c.region))]);
	return random.pick(found.filter((c) => c.region === region));
}

const look = (page: Page) =>
	page.evaluate(async (settingsKey) => {
		await new Promise((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(resolve)),
		);
		const texts = (selector: string) =>
			[...document.querySelectorAll<HTMLElement>(selector)].map((element) =>
				(element.textContent ?? "").replace(/\s+/g, " ").trim(),
			);
		const count = (selector: string) =>
			document.querySelectorAll(selector).length;
		const root = document.documentElement;
		const active = document.activeElement;
		const top = document.elementFromPoint(1, 1)?.closest("dialog:modal");
		const label = (dialog: Element) =>
			dialog.getAttribute("aria-label") ??
			dialog.querySelector("h2")?.textContent;
		return {
			search: location.search,
			layer: history.state?.sessions ?? null,
			settings: localStorage.getItem(settingsKey),
			mains: count("main, [role=main]"),
			sideways: Math.max(root.scrollWidth - root.clientWidth, scrollX),
			loading: texts("[role=status]").includes("Loading sessions"),
			days: texts("fieldset[aria-label=Day] [aria-pressed=true]"),
			views: texts("fieldset[aria-label=View] [aria-pressed=true]"),
			phoneViews: ["list", "condensed", "plan"].filter((name) =>
				// Saved takes the place of the List.
				count(
					`main > .phone-${name}${name === "list" ? ", main > .saved-view" : ""}`,
				),
			),
			typed: document.querySelector<HTMLInputElement>(
				"input[aria-label^='Search sessions']",
			)?.value,
			saved: [...document.querySelectorAll("button[aria-pressed]")]
				.filter((button) =>
					/^(Saved|Show saved only) \d+$/.test(
						(button.textContent ?? "").replace(/\s+/g, " ").trim(),
					),
				)
				.map((button) => ({
					on: button.getAttribute("aria-pressed") === "true",
					count: Number(button.textContent?.match(/\d+/)?.[0]),
				}))[0],
			details: texts("[aria-label='Session details'] h2"),
			emptyPanes: count(".details-pane.is-empty"),
			dialogs: [...document.querySelectorAll("dialog[open]")].map(label),
			modals: count("dialog:modal"),
			top: top ? label(top) : null,
			focus: active === document.body ? "page" : active?.tagName,
			focusInTop: top?.contains(active) ?? true,
			articles: count("main article:not(.saved-view__row.is-unsaved)"),
			keptRows: count("main .saved-view__row.is-unsaved"),
			tableRows: count("main [data-session]"),
			folded: texts("main button")
				.map((text) => Number(text.match(/^Show (\d+) more on now$/)?.[1] ?? 0))
				.reduce((sum, more) => sum + more, 0),
			emptyStates: texts(".empty-state h2").filter(Boolean).length,
			emptyFixes: texts(".empty-state button").filter(Boolean).length,
		};
	}, SETTINGS_KEY);

type Screen = Awaited<ReturnType<typeof look>>;

function startModel(scenario: string): void {
	const known = SCENARIOS.find(({ name }) => name === scenario);
	applyScenario(known ?? { name: scenario, title: "", when: "", look: "" });
	schedule.value ??= reviveSchedule(sample as Payload);
	// Only the desktop layout opens the first session, and a new page has to choose it again.
	layout.value = "phone";
}

function brokenProperties(screen: Screen, width: number): string[] {
	const problems: string[] = [];
	const same = (what: string, shown: unknown, wanted: unknown) => {
		const [a, b] = [JSON.stringify(shown), JSON.stringify(wanted)];
		if (a !== b) problems.push(`${what}: found ${a}, expected ${b}`);
	};

	const address = parseUrl(screen.search);
	const today =
		schedule.value?.days.find(({ end }) => now.value < end)?.index ?? 1;
	const phone = width < 1080;
	batch(() => {
		applySettings(parseSettings(screen.settings, START));
		layout.value = phone ? "phone" : "desktop";
		day.value = address.day ?? today;
		view.value = address.view ?? view.value;
		searchText.value = address.text;
		selectedId.value = address.session;
		savedOnly.value = screen.saved?.on ?? false;
	});

	same("main elements", screen.mains, 1);
	same("sideways scroll", screen.sideways, 0);
	same("loading screen", screen.loading, false);
	same("search field against the address", screen.typed, address.text);
	same("saved sessions", screen.saved?.count, savedSessions.value.length);
	same(
		"day against the address",
		screen.days.map((text) => text.slice(0, 5)),
		[`Day ${day.value}`],
	);
	if (phone) {
		const name = { list: "list", table: "condensed", plan: "plan" };
		same("view against the address", screen.phoneViews, [name[view.value]]);
	} else {
		const name = { list: "List", table: "Table", plan: "Fahrplan" };
		same("view against the address", screen.views, [name[view.value]]);
	}

	const session = current.value;
	if (address.session !== null) {
		same("session in the address", session?.id, address.session);
	}
	const list = !phone && view.value === "list";
	const emptied = shownCount.value === 0 || screen.keptRows > 0;
	if (list && address.session === null && emptied) {
		// The session shown last stays beside an empty list. Which one depends on every letter typed on the way.
		same("details pane", screen.details.length + screen.emptyPanes, 1);
	} else {
		same("open session", screen.details, session ? [session.title] : []);
		same("empty details pane", screen.emptyPanes, 0);
	}

	const grid = !phone && view.value === "plan";
	const blocks = timeline.value.rooms.flatMap((room) => room.blocks).length;
	const wanted = grid ? blocks : shownCount.value;
	const table = !phone && view.value === "table";
	const shown = table ? screen.tableRows : screen.articles + screen.folded;
	same("sessions shown", shown, wanted);
	// What was unsaved in Saved keeps its row, which no new page would have.
	if (wanted === 0 && screen.keptRows === 0) {
		same("messages on an empty screen", screen.emptyStates, 1);
		same("buttons on an empty screen", screen.emptyFixes, 1);
	}

	const optional = ["Fields", "Sessions that could not be read"];
	// Which save brought up the sheet is not in the address or in storage.
	const dialogs = screen.dialogs.filter(
		(name) => !name?.startsWith("Saved, but it overpaps "),
	);
	same(
		"open dialogs",
		dialogs.sort(),
		[
			...(screen.layer === "filters" ? ["Filters"] : []),
			...(phone && session ? ["Session details"] : []),
			...optional.filter((name) => screen.dialogs.includes(name)),
		].sort(),
	);
	same("top dialog shown", screen.top !== null, screen.modals > 0);
	same(`focus in the top dialog (${screen.top})`, screen.focusInTop, true);
	return problems;
}

interface Step {
	name: string;
	keyboard?: boolean;
	run: () => Promise<unknown>;
}

async function nextStep(
	page: Page,
	random: Random,
	touch: boolean,
	tab: string,
): Promise<Step> {
	const chance = random.next();
	if (chance < 0.04) {
		return {
			name: "go back",
			run: async () => {
				await page.goBack();
				if (!page.url().startsWith(DEBUG_URL)) await page.goForward();
			},
		};
	}
	if (chance < 0.07) {
		return { name: "go forward", run: () => page.goForward() };
	}
	if (chance < 0.09) {
		return { name: "reload", run: () => page.reload() };
	}
	if (chance < 0.12) {
		const size = random.pick([PHONE, LAPTOP, DESKTOP]);
		return {
			name: `resize to ${size.width}x${size.height}`,
			run: () => page.setViewportSize(size),
		};
	}
	if (chance < 0.17) {
		return {
			name: "press Escape",
			keyboard: true,
			run: () => page.keyboard.press("Escape"),
		};
	}
	if (chance < 0.22) {
		const key = random.pick([tab, tab, `Shift+${tab}`]);
		const times = 1 + Math.floor(random.next() * 5);
		return {
			name: `press ${key} ${times} times`,
			keyboard: true,
			run: async () => {
				for (let i = 0; i < times; i++) await page.keyboard.press(key);
				const outside = await page.evaluate(
					() => document.activeElement === document.body,
				);
				// Past the last control, Tab leaves the page for the browser's own controls. One more has to bring it back.
				if (outside) await page.keyboard.press(key);
			},
		};
	}

	const found = await visibleControls(page);
	const fields = found.filter((control) => control.field);
	const typing = chance < 0.32 && fields.length > 0;
	const control = typing ? random.pick(fields) : pickControl(random, found);
	const target = controls(page).nth(control.index);
	const named = `"${control.name}" (${control.region}, control ${control.index})`;
	const usesKeys = control.tabStop && !control.blocked;
	if (!typing && usesKeys && random.next() < 0.25) {
		const key = control.tick ? "Space" : "Enter";
		return {
			name: `press ${key} on ${named}`,
			keyboard: true,
			run: async () => {
				await target.focus();
				await page.keyboard.press(key);
			},
		};
	}

	const point = async () => {
		// With a panel or menu open, a click elsewhere lands on the layer that closes it.
		const covered = page.getByRole("button", { name: /^Close the / });
		const how = {
			force: control.blocked || (await covered.count()) > 0,
			timeout: CLICK_LIMIT,
		};
		await (touch ? target.tap(how) : target.click(how));
	};
	const verb = touch ? "tap" : "click";
	if (!typing) return { name: `${verb} ${named}`, run: point };
	const text = random.pick(TEXTS);
	return {
		name: `${verb} ${named} and type ${JSON.stringify(text)}`,
		run: async () => {
			await point();
			const ready = await page.evaluate(() =>
				document.activeElement?.matches("input[type=search]"),
			);
			if (!ready) return;
			await page.keyboard.press("ControlOrMeta+A");
			await page.keyboard.press("Backspace");
			await page.keyboard.type(text);
		},
	};
}

async function walk(page: Page, scenario: string, seed: number): Promise<void> {
	const random = seededRandom(`${seed} ${scenario}`);
	const touch = test.info().project.use.hasTouch ?? false;
	const engine = page.context().browser()?.browserType().name();
	const tab = engine === "webkit" ? "Alt+Tab" : "Tab";
	const actions: string[] = [];
	const events: string[] = [];
	let requests = 0;
	let retries = 0;

	page.on("pageerror", (error) => events.push(`page error: ${error}`));
	page.on("console", (message) => {
		if (message.type() === "error") events.push(`console: ${message.text()}`);
	});
	page.on("request", (request) => {
		if (new URL(request.url()).pathname.startsWith("/api/")) requests++;
	});
	await page.route("**/*", (route) => {
		const url = route.request().url();
		if (url.startsWith(`${DEBUG_URL}/`)) return route.continue();
		events.push(`request to another host: ${url}`);
		return route.abort();
	});
	await mockSessions(page, sample);
	await fixClock(page, NOON);
	page.on("domcontentloaded", () => startModel(scenario));

	const settle = async (extra: (screen: Screen) => string[]) => {
		const deadline = performance.now() + SETTLE_LIMIT;
		for (;;) {
			const screen = await look(page);
			const problems = [
				...brokenProperties(screen, page.viewportSize()?.width ?? 0),
				...extra(screen),
				...events,
			];
			if (requests > retries) problems.push("a request to /api/ on its own");
			if (problems.length === 0) return screen;
			if (events.length > 0 || performance.now() > deadline) {
				throw new Error(problems.join("\n"));
			}
			await page.waitForTimeout(50);
		}
	};

	try {
		await page.goto(`${DEBUG_URL}/?debug=${scenario}`);
		let screen = await settle(() => []);
		for (let i = 0; i < STEPS; i++) {
			const step = await nextStep(page, random, touch, tab);
			actions.push(step.name);
			if (/"Try again"/.test(step.name)) retries++;
			const before = screen;
			await step.run();
			screen = await settle((after) => {
				const problems: string[] = [];
				const lost = after.focus === "page";
				const had = before.focus !== "page" || step.name.includes(" on ");
				if (step.keyboard && had && lost) {
					problems.push("focus fell back to the page after a key press");
				}
				if (step.name === "reload") {
					const [old, fresh] = [before, after].map(({ search }) =>
						JSON.stringify(parseUrl(search)),
					);
					if (old !== fresh) problems.push(`reload: ${old} became ${fresh}`);
				}
				return problems;
			});
		}
	} catch (error) {
		const list = actions.map((name, index) => `${index + 1}. ${name}`);
		throw new Error(
			[
				`Seed ${seed} from "${scenario}" failed at step ${actions.length}:`,
				error instanceof Error ? error.message : String(error),
				`Address: ${page.url()}`,
				"Steps:",
				...list,
			].join("\n"),
		);
	} finally {
		await test.info().attach("steps", { body: actions.join("\n") });
	}
}

// To replay a seed or try a new one:
// RANDOM_SEED=6 bun run test:e2e -- tests/random.e2e.ts --project phone -g "phone walks extra seed 6 from offline"
const extraSeed = process.env.RANDOM_SEED;

function declareWalks(): void {
	for (const { scenario, seed } of WALKS) {
		test(`seed ${seed} from ${scenario}`, async ({ page }) => {
			await walk(page, scenario, seed);
		});
	}
	if (extraSeed === undefined) return;
	for (const { scenario } of WALKS) {
		test(`extra seed ${extraSeed} from ${scenario}`, async ({ page }) => {
			await walk(page, scenario, Number(extraSeed));
		});
	}
}

test.describe.configure({ timeout: 180_000 });

test.describe("desktop walks", () => {
	test.skip(
		() => test.info().project.name !== "desktop",
		"Runs in the desktop project; the walks also change to the laptop size.",
	);
	declareWalks();
});

test.describe("phone walks", () => {
	test.skip(
		() => test.info().project.name !== "phone",
		"Runs in the phone project.",
	);
	declareWalks();
});

test.describe("WebKit walks", () => {
	test.use({ inWebKit: true });
	test.skip(
		() => test.info().project.name !== "phone",
		"Runs in the phone project, because phone-webkit does not list this suite.",
	);
	declareWalks();
});

test.describe("fixed steps on the desktop", () => {
	test.skip(
		() => test.info().project.name !== "desktop",
		"Runs in the desktop project.",
	);

	test("leaving and coming back keeps filter text out of the session search", async ({
		page,
	}) => {
		await page.goto(`${DEBUG_URL}/?debug=sample&q=a`);
		const search = page.getByRole("searchbox", { name: "Search sessions" });
		await page.getByRole("button", { name: /^Room/ }).click();
		await page.getByRole("searchbox", { name: "Find in room" }).click();
		await page.keyboard.type("abc");
		await expect(search).toHaveValue("a");

		await page.goBack();
		expect(page.url()).toBe("about:blank");
		await page.goForward();
		await expect(search).toHaveValue("a");
		expect(parseUrl(new URL(page.url()).search).text).toBe("a");
	});

	test("Escape after widening the window with the Fields panel open keeps focus on a control", async ({
		page,
	}) => {
		await page.setViewportSize(PHONE);
		await page.goto(`${DEBUG_URL}/?debug=sample`);
		await page.getByRole("button", { name: "Filters", exact: true }).click();
		await page.getByRole("button", { name: "Edit filters" }).click();
		const fields = page.getByRole("dialog", { name: "Fields" });
		await expect(fields).toBeVisible();

		await page.setViewportSize(DESKTOP);
		await expect(page.getByRole("dialog", { name: "Filters" })).toBeHidden();
		await expect(fields.locator(":focus")).toHaveCount(1);
		await page.keyboard.press("Escape");
		await expect(fields).toBeHidden();
		await expect(
			page.getByRole("button", { name: "Edit filters" }),
		).toBeFocused();
	});
});

test.describe("fixed steps in WebKit", () => {
	test.use({ inWebKit: true });
	test.skip(
		() => test.info().project.name !== "phone",
		"Runs in the phone project, because phone-webkit does not list this suite.",
	);

	test("Escape in the desktop Fields panel returns focus to the button that opened it", async ({
		page,
	}) => {
		await page.setViewportSize(DESKTOP);
		await page.goto(`${DEBUG_URL}/?debug=sample`);
		const fields = page.getByRole("dialog", { name: "Fields" });
		for (const name of ["Edit filters", /^In \d+ fields$/]) {
			const opener = page.getByRole("button", { name });
			await opener.tap();
			await expect(fields).toBeVisible();
			await page.keyboard.press("Escape");
			await expect(fields).toBeHidden();
			await expect(opener).toBeFocused();
		}
	});

	test("Shift+Tab in the Fields dialog does not reach the filters below it", async ({
		page,
	}) => {
		await page.goto(`${DEBUG_URL}/?debug=sample`);
		await page.getByRole("button", { name: "Filters", exact: true }).tap();
		const filters = page.getByRole("dialog", { name: "Filters" });
		const edit = filters.getByRole("button", { name: "Edit filters" });
		await edit.tap();
		const fields = page.getByRole("dialog", { name: "Fields" });
		const close = fields.getByRole("button", { name: "Close" });
		await expect(close).toBeFocused();
		await page.keyboard.press("Shift+Alt+Tab");
		await expect(fields).toBeFocused();
		// The second press leaves the page for the browser's own controls, and the third comes back.
		await page.keyboard.press("Shift+Alt+Tab");
		await expect(filters.locator(":focus")).toHaveCount(0);
		await page.keyboard.press("Shift+Alt+Tab");
		await expect(fields.locator(":focus")).toHaveCount(1);

		await close.tap();
		await expect(fields).toBeHidden();
		await expect(edit).toBeFocused();
		const finished = filters.getByRole("checkbox", { name: "Show finished" });
		await finished.tap();
		await expect(finished).toBeChecked();
	});
});
