import type { Locator, Page } from "@playwright/test";
import { DEFAULT_FIELDS } from "../src/core/fields";
import type { Settings } from "../src/core/types";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import {
	test as base,
	DEBUG_URL,
	expect,
	fixClock,
	mockSessions,
	NOON,
	openApp,
} from "./support/app";

/**
 * Linux gives every letter a whole number of pixels at normal screen density, macOS does not, so a short label is up
 * to 2px wider or narrower there. Only values that follow from the width of a text get this tolerance, through
 * `byText`; all others allow for rounding only.
 */
const TEXT_TOLERANCE = 2;
const ROUNDING = 1;

// Positions and sizes are x, y, width and height in CSS pixels; null leaves out what a longer text decides.
type Size = number | { byText: number } | null;
type Box = [Size, Size, Size, Size];
type Look = [Locator, Box | null, Css?];
type Css = Record<string, string | RegExp>;
type Theme = "light" | "dark";

const GREEN = "#75b54b";
const NEAR_BLACK = "#031202";
const PALE = "#dfeed5";
const PALE_FILL = "#f8fbf4";
const TYPES = { official: GREEN, assembly: "#fab93e", sos: "#eb5d9d" };
const TRACKS = {
	community: "#7eae83",
	art: "#fab93e",
	ethics: "#eb6f83",
	security: "#999fcd",
	hardware: "#f28931",
	science: "#13aea3",
};
const LIGHT = {
	bg: "#f8fbf4",
	ink: NEAR_BLACK,
	muted: "#4b5947",
	line: "#d8e2d0",
	hover: "#ebf3e3",
	field: "#ffffff",
};
const DARK = {
	bg: "#0b1709",
	ink: "#eef5e9",
	muted: "#a9b8a2",
	line: "#263a20",
	hover: "#142510",
	field: "#142510",
};
const COLOURS = { light: LIGHT, dark: DARK };
const PANEL = "#16290f";
const LINE_ON_COLOUR = "rgba(3, 18, 2, 0.35)";
const LINE_ON_PANEL = "#35502b";

const LOBBY = "The big lobby hack? EU Digital Omnibus targeting GDPR";
const RAILWAY = "Securing Future Railway Radio – What we can learn from GSM-R";
const SENSORS =
	"Data Silence: How Environmental Monitoring Systems Are Built Not to See";
const FAIRPHONE = "Fairphone Meetup (all creatures welcome)";
const DREAM = "The Dream Machine";
const FAKE_DEVS =
	"Fake Devs, Real Threat: Disrupting the DPRK IT Worker Pipeline";

const HOURS = [12, 13, 14, 15, 16, 17, 18, 19].map((hour) => `${hour}:00`);

const check = expect.configure({ soft: true });

const test = base.extend<{ ownHostOnly: undefined }>({
	ownHostOnly: [
		async ({ context, baseURL }, use) => {
			const own = [baseURL, DEBUG_URL].map((url) => new URL(url ?? "").host);
			const foreign: string[] = [];
			context.on("request", (request) => {
				const { protocol, host } = new URL(request.url());
				if (!protocol.startsWith("http") || own.includes(host)) return;
				foreign.push(request.url());
			});
			await use(undefined);
			expect(foreign, "requests to other hosts").toEqual([]);
		},
		{ auto: true },
	],
});

// Each test measures a whole screen, one part after the other.
test.describe.configure({ timeout: 90_000 });

const idOf = (title: string): string => {
	const found = sample.sessions.find((session) => session.title === title);
	if (!found) throw new Error(`no session called ${title}`);
	return found.id;
};

const SAVED = ["Notes from AI Hell", RAILWAY, SENSORS].map(idOf);
const WITH_GERMAN: Partial<Settings> = {
	filters: {
		languages: { en: true, de: true, other: true },
		types: { official: true, assembly: true, sos: true, other: true },
		facets: {},
		showFinished: false,
	},
};

// The drawings of the Table are older than its Overlap column.
const WITHOUT_OVERLAP = {
	fields: {
		...DEFAULT_FIELDS,
		show: DEFAULT_FIELDS.show.filter((key) => key !== "overlap"),
	},
	overlapColumn: true,
};

async function show(
	page: Page,
	address: Record<string, string> = {},
	settings: Partial<Settings> & { overlapColumn?: boolean } = {},
): Promise<void> {
	await page.addInitScript(
		(stored) => localStorage.setItem("sessions-settings", stored),
		JSON.stringify({ version: 1, saved: SAVED, ...settings }),
	);
	const search = new URLSearchParams({
		debug: "sample",
		now: "2026-12-27T12:05",
		...address,
	});
	await page.goto(`${DEBUG_URL}/?${search}`);
	await expect
		.poll(
			() =>
				page.evaluate(() =>
					[...document.fonts]
						.filter((font) => font.status === "loaded")
						.map((font) => font.family.replaceAll('"', "")),
				),
			"loaded fonts",
		)
		.toEqual(expect.arrayContaining(["Atkinson Next", "Jersey 10"]));
}

const picture = (page: Page, name: string) =>
	page.screenshot({ path: `test-results/design/${name}.png` });

const rgb = (hex: string): string => {
	if (!hex.startsWith("#")) return hex;
	const [r, g, b] = [1, 3, 5].map((at) =>
		Number.parseInt(hex.slice(at, at + 2), 16),
	);
	return `rgb(${r}, ${g}, ${b})`;
};

const letters = (size: number, weight: 400 | 700, colour: string): Css => ({
	"font-family": /^"Atkinson Next"/,
	"font-size": `${size}px`,
	"font-weight": `${weight}`,
	color: rgb(colour),
});
const pixels = (size: number, colour: string): Css => ({
	"font-family": /^"Jersey 10"/,
	"font-size": `${size}px`,
	"font-weight": "400",
	color: rgb(colour),
});
const fill = (colour: string): Css => ({ "background-color": rgb(colour) });
const CLEAR = fill("rgba(0, 0, 0, 0)");
const edge = (
	side: "top" | "right" | "bottom" | "left",
	width: number,
	colour: string,
	style = "solid",
): Css => ({
	[`border-${side}-width`]: `${width}px`,
	[`border-${side}-style`]: style,
	[`border-${side}-color`]: rgb(colour),
});
const frame = (width: number, colour: string): Css => ({
	...edge("top", width, colour),
	...edge("right", width, colour),
	...edge("bottom", width, colour),
	...edge("left", width, colour),
});
const pressed: Css = { ...fill(GREEN), color: rgb(NEAR_BLACK) };

const byText = (size: number): Size => ({ byText: size });
const wrong = (value: number, size: Size): boolean => {
	if (size === null) return false;
	if (typeof size === "number") return Math.abs(value - size) > ROUNDING;
	return Math.abs(value - size.byText) > TEXT_TOLERANCE;
};

async function differences([locator, box, css = {}]: Look): Promise<string[]> {
	if ((await locator.count()) === 0) return [`${locator}: not on screen`];
	const found = await locator
		.evaluate(
			(element, properties) => {
				const { x, y, width, height } = element.getBoundingClientRect();
				const style = getComputedStyle(element);
				return {
					box: [x, y, width, height],
					css: properties.map((name) => style.getPropertyValue(name)),
				};
			},
			Object.keys(css),
			{ timeout: 1000 },
		)
		.catch((error: Error) => error.message.split("\n")[0] ?? "");
	if (typeof found === "string") return [`${locator}: ${found}`];
	const boxes = (box ?? []).flatMap((size, at) => {
		const value = found.box[at] ?? Number.NaN;
		if (!wrong(value, size)) return [];
		const expected = typeof size === "object" ? size?.byText : size;
		const name = ["x", "y", "width", "height"][at];
		return `${locator}: ${name} is ${value.toFixed(1)}, not ${expected?.toFixed(1)}`;
	});
	const styles = Object.entries(css).flatMap(([name, expected], at) => {
		const value = found.css[at] ?? "";
		const fits =
			typeof expected === "string" ? value === expected : expected.test(value);
		return fits ? [] : `${locator}: ${name} is ${value}, not ${expected}`;
	});
	return [...boxes, ...styles];
}

// Checks go on after a difference, so that one run lists them all. After the first one the screen has long settled.
const settleTime = () => (base.info().errors.length === 0 ? 5000 : 1000);

async function expectLook(parts: Look[]): Promise<void> {
	await check
		.poll(async () => (await Promise.all(parts.map(differences))).flat(), {
			message: "differences from the design",
			timeout: settleTime(),
		})
		.toEqual([]);
}

// Boxes beside each other, the same gap between them, the last one ending at a fixed place.
async function expectRow(
	end: number,
	gap: number,
	boxes: Locator[],
): Promise<void> {
	await check
		.poll(
			async () => {
				const found = await Promise.all(
					boxes.map((one) =>
						one.boundingBox({ timeout: 500 }).catch(() => null),
					),
				);
				const edges = found.map((box) => [
					box?.x ?? Number.NaN,
					(box?.x ?? Number.NaN) + (box?.width ?? Number.NaN),
				]);
				return edges.flatMap(([, right = Number.NaN], at) => {
					const next = edges[at + 1]?.[0];
					const wanted = next === undefined ? end : next - gap;
					if (Math.abs(right - wanted) <= ROUNDING) return [];
					return `${boxes[at]}: ends at ${right.toFixed(1)}, not ${wanted.toFixed(1)}`;
				});
			},
			{
				message: "edges and gaps of a row",
				timeout: settleTime(),
			},
		)
		.toEqual([]);
}

const expectBox = (locator: Locator, box: Box) => expectLook([[locator, box]]);
const expectCss = (locator: Locator, css: Css) =>
	expectLook([[locator, null, css]]);

async function expectInOrder(scope: Locator, parts: string[]): Promise<void> {
	await check
		.poll(async () => {
			const text = (await scope.textContent()) ?? "";
			let from = 0;
			for (const part of parts) {
				const at = text.indexOf(part, from);
				if (at === -1) return part;
				from = at + part.length;
			}
			return "";
		}, "first text missing or out of order")
		.toBe("");
}

const main = (page: Page) => page.getByRole("main");
const sidebar = (page: Page) =>
	page.getByRole("complementary", { name: "Day and filters" });
const jumpBar = (page: Page) =>
	page.getByRole("navigation", { name: "Jump to a time" });
const views = (page: Page) => page.getByRole("group", { name: "View" });
const button = (scope: Page | Locator, name: string | RegExp) =>
	scope.getByRole("button", { name, exact: true });
const checkbox = (scope: Locator, name: RegExp) =>
	scope.getByRole("checkbox", { name });
const pane = (page: Page) =>
	page.getByRole("complementary", { name: "Session details" });
const starOf = (scope: Locator, title: string) =>
	button(scope, `Save: ${title}`);
const row = (scope: Locator, role: "article" | "row", title: string) =>
	scope.getByRole(role).filter({
		has: scope.page().locator(`[data-session="${idOf(title)}"]`),
	});
const face = (scope: Locator) => scope.locator(".citizen__body").first();

const isWidth =
	(width: number) =>
	({ viewport }: { viewport: { width: number } | null }) =>
		viewport?.width !== width;

async function expectSidebar(
	page: Page,
	{ german = false, reset = false } = {},
): Promise<void> {
	const side = sidebar(page);
	const day = (label: string) => button(side, new RegExp(`^${label}`));
	const facet = (label: string) => button(side, new RegExp(`^${label} ?Any$`));
	await expectInOrder(side, [
		"Sessions",
		"Day 1",
		"Sun 27",
		"Day 2",
		"Mon 28",
		"Day 3",
		"Tue 29",
		"Day 4",
		"Wed 30",
		"Language",
		"English44",
		"German33",
		"Other / unspecified2",
		"Type",
		"Official39",
		"Assembly16",
		"Self-organized7",
		"Other4",
		"Duration",
		"Room",
		"Track",
		"Recording",
		"Show finished",
		"Edit filters",
		...(reset ? ["Reset"] : []),
		// The design has no line about the data; it was added between the buttons and the drawing.
		"70 sessions · data from 12:05",
	]);
	await check(button(side, "Reset")).toHaveCount(reset ? 1 : 0);
	const height = page.viewportSize()?.height ?? 0;
	await expectLook([
		[side, [0, 0, 248, height], fill(NEAR_BLACK)],
		[
			side.getByRole("img", { name: "40C3" }),
			[24, 28, 50.5, 66],
			{ color: rgb(PALE) },
		],
		[
			side.getByRole("heading", { level: 1 }),
			[88.5, 38, null, 46],
			pixels(46, DARK.ink),
		],
		[day("Day 1"), [12, 120, 56, 52], pressed],
		[day("Day 2"), [68, 120, 56, 52], CLEAR],
		[day("Day 4"), [180, 120, 56, 52], CLEAR],
		[side.getByText("Day 2"), null, letters(16, 700, DARK.ink)],
		[side.getByText("Sun 27"), null, letters(14, 400, NEAR_BLACK)],
		[side.getByText("Mon 28"), null, letters(14, 400, DARK.muted)],
		[
			side.getByRole("heading", { name: "Language" }),
			[24, 196, 200, 22.4],
			letters(16, 700, DARK.ink),
		],
		[
			checkbox(side, /^English/),
			[24, 232.4, 22, 22],
			{ ...fill(GREEN), ...frame(2, GREEN) },
		],
		[
			checkbox(side, /^German/),
			[24, 270.4, 22, 22],
			german
				? { ...fill(GREEN), ...frame(2, GREEN) }
				: { ...CLEAR, ...frame(2, DARK.muted) },
		],
		[
			side.getByText("English"),
			[54, 232.2, null, 22.4],
			letters(16, 400, DARK.ink),
		],
		[side.getByText("44"), null, letters(16, 400, DARK.muted)],
		[
			side.getByRole("heading", { name: "Type" }),
			[24, 356.4, 200, 22.4],
			letters(16, 700, DARK.ink),
		],
		[checkbox(side, /^Official/), [24, 393.8, 22, 22], fill(GREEN)],
		[checkbox(side, /^Assembly/), [24, 433.8, 22, 22], fill(GREEN)],
		[checkbox(side, /^Self-organized/), [24, 473.8, 22, 22], fill(GREEN)],
		[checkbox(side, /^Other ?4/), [24, 513.8, 22, 22], fill(GREEN)],
		[side.locator(".citizen").nth(0), [54, 391.8, 26, 26]],
		[side.locator(".citizen").nth(3), [54, 511.8, 26, 26]],
		[side.locator(".filter-facets"), [12, 560.8, 224, 169]],
		[side.locator(".filter-facets"), null, edge("top", 1, DARK.line)],
		[facet("Duration"), [12, 569.8, 224, 40]],
		[facet("Room"), [12, 609.8, 224, 40]],
		[facet("Track"), [12, 649.8, 224, 40]],
		[facet("Recording"), [12, 689.8, 224, 40]],
		[side.getByText("Duration"), null, letters(16, 700, DARK.ink)],
		[side.getByText("Any").first(), null, letters(16, 400, DARK.muted)],
		[
			checkbox(side, /^Show finished/),
			[24, 754.8, 22, 22],
			{ ...CLEAR, ...frame(2, DARK.muted) },
		],
		[
			button(side, "Edit filters"),
			[12, 784.8, null, 40],
			{
				...letters(16, 700, DARK.ink),
				"text-decoration-line": "underline",
			},
		],
		[
			side.getByText("70 sessions"),
			[12, 836.8, 224, 19.6],
			letters(14, 400, DARK.muted),
		],
	]);
	for (const [at, colour] of Object.values(TYPES).entries()) {
		await check(side.locator(".citizen__body").nth(at)).toHaveCSS(
			"fill",
			rgb(colour),
		);
	}
}

async function expectBars(
	page: Page,
	{
		right,
		view,
		theme = "light",
		times = ["Now", ...HOURS],
		fieldsOpen = false,
		savedWord = true,
	}: {
		right: number;
		view: "List" | "Table" | "Fahrplan";
		theme?: Theme;
		times?: string[];
		fieldsOpen?: boolean;
		savedWord?: boolean;
	},
): Promise<void> {
	const { ink, muted, line, field, bg } = COLOURS[theme];
	const search = page.getByRole("searchbox", { name: "Search sessions" });
	const searchBar = main(page).locator(".toolbar__search");
	const scope = main(page).getByTitle("Choose which fields search looks in");
	const saved = button(page, /^Saved 3$/);
	const jumps = jumpBar(page).getByRole("button");
	const themeButton = button(page, "Switch between light and dark");
	const [list, table, plan] = ["List", "Table", "Fahrplan"].map((name) =>
		button(views(page), name),
	) as [Locator, Locator, Locator];
	const state = (on: boolean) => (on ? pressed : CLEAR);
	await check(search).toHaveAttribute("placeholder", "Search sessions");
	await check(button(page, "Clear search")).toHaveCount(0);
	await check(scope).toHaveText("In 5 fields");
	await check(saved).toHaveText("Saved 3");
	await check(jumps).toHaveText(times);
	await check(jumps.first()).toHaveAttribute("aria-pressed", "true");
	await check(views(page).getByRole("button")).toHaveText([
		"List",
		"Table",
		"Fahrplan",
	]);
	await expectLook([
		[page.locator("html"), null, fill(bg)],
		[searchBar, [276, 24, null, 50], { ...fill(field), ...frame(2, ink) }],
		[search, null, { ...letters(17, 400, ink), "padding-left": "48px" }],
		[
			scope,
			[null, 31, 120, 36],
			{ ...letters(16, 700, ink), ...state(fieldsOpen) },
		],
		[
			saved,
			[null, 24, byText(savedWord ? 125.6 : 57.6), 50],
			{ ...letters(16, 700, ink), ...frame(2, ink), ...CLEAR },
		],
		[themeButton, [right - 74, 24, 50, 50], { color: rgb(ink) }],
		[
			jumps.nth(0),
			[266, 86, byText(times[0] === "Now" ? 52.3 : 64.8), 44],
			letters(16, 700, muted),
		],
		[
			jumps.nth(0),
			null,
			{ "box-shadow": `${rgb(ink)} 0px -3px 0px 0px inset` },
		],
		[jumps.nth(1), [null, 86, byText(64.8), 44], letters(16, 700, muted)],
		[jumps.nth(1), null, { "box-shadow": "none" }],
		// The design cuts the last label off hard. The bar fades it, so that "23:00" never reads as "23".
		[jumpBar(page), [266, 86, null, 44], { "mask-image": /linear-gradient/ }],
		[
			main(page).locator(".view-bar"),
			[248, 74, right - 248, 57],
			edge("bottom", 1, line),
		],
		[views(page), [null, 84, byText(222.3), 38], frame(2, ink)],
		[
			list,
			[null, 86, byText(55.5), 34],
			{ ...letters(16, 700, view === "List" ? NEAR_BLACK : ink) },
		],
		[list, null, state(view === "List")],
		[table, [null, 86, byText(69), 34], state(view === "Table")],
		[plan, [null, 86, byText(93.8), 34], state(view === "Fahrplan")],
	]);
	await expectRow(right - 24, 8, [searchBar, saved, themeButton]);
	await expectRow(right - 82, 15, [scope, saved]);
	await expectRow(right - 26, 0, [list, table, plan]);
	const fields = button(page, "Fields");
	if (view === "Table") {
		await expectLook([
			[
				fields,
				[null, 84, byText(95.4), 38],
				{ ...letters(16, 700, ink), ...frame(2, ink), ...state(fieldsOpen) },
			],
		]);
		await expectRow(right - 24, 8, [fields, views(page)]);
	} else {
		await expectRow(right - 24, 8, [views(page)]);
		await check(fields).toHaveCount(0);
	}
}

interface DetailsLook {
	type: string;
	title: string;
	from: string;
	state: string;
	room: string;
	language: string;
	description?: string;
	facts: [string, string][];
	overlap?: { heading: string; sessions: string[] };
	related: [string, [string, string][]][];
	theme: Theme;
	colour: string;
	save: "Save" | "Saved";
	closable: boolean;
	titleSize: 46 | 36;
	x: number;
	width: number;
	titleHeight: number;
	timesTop: number;
	hubTop: number;
	descriptionTop?: number;
	factsTop: number;
	headingTops: number[];
}

const OVERLAP_GAP = 22;

async function expectPane(page: Page, look: DetailsLook): Promise<void> {
	const { theme, colour, x, width } = look;
	const details = pane(page);
	const dark = theme === "dark";
	const ink = dark ? DARK.ink : NEAR_BLACK;
	const muted = dark ? DARK.muted : NEAR_BLACK;
	const line = dark ? LINE_ON_PANEL : LINE_ON_COLOUR;
	const accent = dark ? colour : NEAR_BLACK;
	const inner = width - 2 * (width === 360 ? 24 : 32);
	const left = x + (width - inner) / 2;
	const column = (inner - 16) / 2;
	const second = left + column + 16;
	await expectInOrder(details, [
		look.type,
		look.title,
		look.from,
		look.state,
		look.room,
		look.language,
		...(look.overlap ? [look.overlap.heading, ...look.overlap.sessions] : []),
		"Open on the hub",
		look.description ?? "",
		...look.facts.flat(),
		...look.related.flatMap(([heading, rows]) => [heading, ...rows.flat()]),
	]);
	await check(details.getByRole("term")).toHaveText(
		look.facts.map(([label]) => label),
	);
	await check(details.getByRole("definition")).toHaveText(
		look.facts.map(([, value]) => value),
	);
	await check(details.getByRole("heading", { level: 3 })).toHaveText([
		...(look.overlap ? [look.overlap.heading] : []),
		...look.related.map(([heading]) => heading),
	]);
	await check(button(details, "Close details")).toHaveCount(
		look.closable ? 1 : 0,
	);
	// The drawings are older than the overlap block, which pushes down all that follows it.
	let shift = 0;
	if (look.overlap) {
		const block = details.getByRole("region", { name: "Overpaps" });
		await check(block).toBeVisible();
		shift = ((await block.boundingBox())?.height ?? 0) + OVERLAP_GAP;
	}
	const right = x + width;
	const height = page.viewportSize()?.height ?? 0;
	await expectLook([
		[details, [x, 0, width, height], fill(dark ? PANEL : colour)],
		[details.locator(".citizen"), [left, 24, 92, 92]],
		[face(details), null, { fill: rgb(dark ? colour : PALE_FILL) }],
		[
			details.getByText(look.type),
			[left, 132, inner, 22.4],
			letters(16, 700, ink),
		],
		[
			details.getByRole("heading", { level: 2 }),
			[left, 162.4, inner, look.titleHeight],
			pixels(look.titleSize, accent),
		],
		[
			details.getByText(look.from),
			[left, look.timesTop, column, 26.3],
			letters(21, 700, ink),
		],
		[
			details.getByText(look.state, { exact: true }),
			[left, look.timesTop + 28.2, column, 22.4],
			letters(16, 400, muted),
		],
		[
			details.locator(".details-body__room"),
			[second, look.timesTop, column, null],
			letters(21, 700, ink),
		],
		[
			details.getByText(look.language, { exact: true }),
			[second, null, column, 22.4],
			letters(16, 400, muted),
		],
		[
			details.getByRole("link", { name: /^Open on the hub/ }),
			[left, look.hubTop + shift, inner, 56],
			{ ...letters(18, 700, dark ? NEAR_BLACK : PALE_FILL), ...fill(accent) },
		],
		[button(details, look.save), [null, 24, null, 44], letters(16, 700, ink)],
		[
			details.getByRole("term").first(),
			[left, look.factsTop + shift, 92, 21.6],
			letters(16, 400, muted),
		],
		[
			details.getByRole("definition").first(),
			[left + 102, look.factsTop + shift, inner - 102, 21.6],
			letters(16, 700, ink),
		],
	]);
	if (look.description) {
		await expectLook([
			[
				details.getByText(look.description),
				[left, (look.descriptionTop ?? 0) + shift, inner, null],
				{ ...letters(18, 400, ink), "line-height": "27px" },
			],
		]);
	}
	if (look.closable) {
		await expectBox(button(details, "Close details"), [right - 64, 24, 44, 44]);
	}
	for (const [at, top] of look.headingTops.entries()) {
		const heading = details
			.getByRole("heading", { level: 3 })
			.nth(at + (look.overlap ? 1 : 0));
		await expectLook([
			[
				heading,
				[left, top + shift, inner, 30.4],
				{ ...letters(16, 700, ink), ...edge("bottom", 2, ink) },
			],
			[
				heading.locator("+ button"),
				[left, top + shift + 30.4, inner, null],
				edge("bottom", 1, line),
			],
		]);
	}
	const row = look.related[0]?.[1][0];
	if (!row) return;
	const [time, title] = row;
	await expectLook([
		[
			details.getByText(time, { exact: true }).first(),
			null,
			letters(16, 700, ink),
		],
		[
			details.getByText(title, { exact: true }).first(),
			null,
			letters(16, 400, ink),
		],
	]);
}

// Not in the design: the row "Format", which the feed fills.
const FORMAT: [string, string] = ["Format", "Talk"];

const LOBBY_PANE = {
	type: "Official talk, 1 h",
	title: LOBBY,
	from: "12:10 to 13:10",
	state: "Starts in 5 min",
	room: "fork",
	language: "English",
	description:
		"How lobbying and EU procedure were used to push for a weaker GDPR.",
	facts: [
		["Speakers", "Max Schrems"],
		["Track", "Ethics, Society and Politics"],
		["Recording", "Recorded, watch it later"],
		FORMAT,
	],
	overlap: {
		heading: "Would overpap 2 saved sessions",
		sessions: ["Notes from AI Hell", RAILWAY],
	},
	related: [
		[
			"Next in this room",
			[
				["13:25", "BirdGPT: Wer trainiert hier eigentlich wen?"],
				["14:20", "Celestial navigation with lots of math"],
			],
		],
	],
	theme: "light",
	colour: TYPES.official,
	save: "Save",
	closable: false,
	titleSize: 46,
	titleHeight: 132.5,
	timesTop: 316.9,
	hubTop: 391.5,
	descriptionTop: 469.5,
	factsTop: 543.5,
	headingTops: [673.9],
} satisfies Omit<DetailsLook, "x" | "width">;

const FAIRPHONE_PANE: DetailsLook = {
	type: "Self-organized session, 1 h 25 min",
	title: FAIRPHONE,
	from: "13:00 to 14:25",
	state: "Starts in 55 min",
	room: "SoS Lecture A1.b",
	language: "German and English",
	facts: [
		["Speakers", "Dia mde, t_aus_m"],
		["Recording", "Not recorded, be there"],
	],
	overlap: {
		heading: "Would overpap 2 saved sessions",
		sessions: [RAILWAY, SENSORS],
	},
	related: [],
	theme: "dark",
	colour: TYPES.sos,
	save: "Save",
	closable: false,
	titleSize: 46,
	x: 1036,
	width: 404,
	titleHeight: 132.5,
	timesTop: 316.9,
	hubTop: 417.8,
	factsTop: 493.8,
	headingTops: [],
};

const ON_NOW = [
	"Frikadellendiplom (Hygieneschulung nach §§ 42, 43 IfSG)",
	"Welcome to the House of Tea \\o/ <3 (from 11h00 on)",
	"Workshop for the cutest LED earrings/pins EVER! (45 minutes) (DE/ENG)",
	"Opening Jam",
] as const;

test.describe("tokens", () => {
	test.skip(isWidth(1440), "the values do not depend on the window");

	const SHARED = {
		"--near-black": NEAR_BLACK,
		"--pale": PALE,
		"--green": GREEN,
		"--type-official": GREEN,
		"--type-assembly": "#fab93e",
		"--type-sos": "#eb5d9d",
		"--type-other": "#999fcd",
		"--track-community": "#7eae83",
		"--track-art": "#fab93e",
		"--track-ethics": "#eb6f83",
		"--track-security": "#999fcd",
		"--track-hardware": "#f28931",
		"--track-science": "#13aea3",
		"--track-entertainment": "#b78fbf",
		"--track-dj": "#cfe04f",
		"--track-live": "#5cc8e8",
	};
	const SIDEBAR = {
		"--ink": DARK.ink,
		"--muted": DARK.muted,
		"--line": DARK.line,
		"--hover": DARK.hover,
		"--citizen-outline": "rgba(0, 0, 0, 0)",
	};
	const PLANE = {
		light: {
			"--muted": NEAR_BLACK,
			"--line": LINE_ON_COLOUR,
			"--hover": "rgba(3, 18, 2, 0.1)",
			"--title": NEAR_BLACK,
			"--button": NEAR_BLACK,
			"--button-ink": PALE_FILL,
			"--citizen-fill": PALE_FILL,
		},
		dark: {
			"--panel": PANEL,
			"--line": LINE_ON_PANEL,
			"--hover": "#203818",
			"--title": GREEN,
			"--button": GREEN,
			"--button-ink": NEAR_BLACK,
			"--citizen-fill": GREEN,
		},
	};

	const colours = (scope: Locator, names: string[]) =>
		scope.evaluate((element, tokens) => {
			const probe = document.createElement("i");
			element.append(probe);
			const seen = tokens.map((token) => {
				if (!getComputedStyle(probe).getPropertyValue(token)) return "not set";
				probe.style.color = `var(${token})`;
				return getComputedStyle(probe).color;
			});
			probe.remove();
			return Object.fromEntries(tokens.map((token, at) => [token, seen[at]]));
		}, names);

	async function expectColours(
		scope: Locator,
		expected: Record<string, string>,
	): Promise<void> {
		await check
			.poll(() => colours(scope, Object.keys(expected)))
			.toEqual(
				Object.fromEntries(
					Object.entries(expected).map(([token, hex]) => [token, rgb(hex)]),
				),
			);
	}

	for (const theme of ["light", "dark"] as const) {
		test(`every colour has its value in the ${theme} theme`, async ({
			page,
		}) => {
			await fixClock(page, NOON);
			await mockSessions(page, sample);
			await page.emulateMedia({ colorScheme: theme });
			await openApp(page, `?s=${idOf(LOBBY)}`);
			await expect(pane(page)).toBeVisible();
			const { bg, ink, muted, line, hover, field } = COLOURS[theme];
			await expectColours(page.locator("body"), {
				...SHARED,
				"--bg": bg,
				"--ink": ink,
				"--muted": muted,
				"--line": line,
				"--hover": hover,
				"--field": field,
				"--citizen-outline":
					theme === "light" ? NEAR_BLACK : "rgba(0, 0, 0, 0)",
			});
			await expectColours(sidebar(page), SIDEBAR);
			await expectColours(pane(page), PLANE[theme]);
		});
	}

	test("sizes follow the visitor's text size and match the design at 16px", async ({
		page,
	}) => {
		await fixClock(page, NOON);
		await mockSessions(page, sample);
		await openApp(page);
		await expect(sidebar(page)).toBeVisible();
		const sizes = () =>
			page.evaluate(() => {
				const probe = document.createElement("i");
				document.body.append(probe);
				const seen = [
					"--size-view-heading",
					"--size-session-title-large",
					"--size-card-title",
					"--size-text",
					"--size-table",
					"--control",
				].map((token) => {
					probe.style.fontSize = `var(${token})`;
					return getComputedStyle(probe).fontSize;
				});
				probe.remove();
				return seen;
			});
		check(await sizes()).toEqual([
			"48px",
			"46px",
			"18px",
			"16px",
			"15px",
			"44px",
		]);
		await expectCss(page.locator("html"), {
			"font-size": "16px",
			"font-family": /^"Atkinson Next", "Helvetica Neue", Arial, sans-serif$/,
		});
		await expectCss(sidebar(page).getByRole("heading", { level: 1 }), {
			"font-family": /^"Jersey 10", "Arial Narrow", sans-serif$/,
		});

		await page.evaluate(() => {
			document.documentElement.style.fontSize = "20px";
		});
		check(await sizes()).toEqual([
			"60px",
			"57.5px",
			"22.5px",
			"20px",
			"18.75px",
			"44px",
		]);
	});
});

test.describe("desktop, 1440 by 1000", () => {
	test.skip(isWidth(1440), "drawn at 1440 by 1000");

	for (const [theme, open, details] of [
		["light", LOBBY, { ...LOBBY_PANE, x: 1036, width: 404 }],
		["dark", FAIRPHONE, FAIRPHONE_PANE],
	] as const) {
		test(`List view, ${theme} theme, session open, without lines of tags`, async ({
			page,
		}) => {
			await show(page, { theme, s: idOf(open) });
			await expectSidebar(page);
			await expectBars(page, { right: 1036, view: "List", theme });
			await expectPane(page, details);

			const { bg, ink, muted, line } = COLOURS[theme];
			const list = main(page);
			const rows = list.getByRole("article");
			const headings = list.getByRole("heading", { level: 2 });
			const first = rows.nth(0);
			const more = button(list, "Show 8 more on now");
			await check(headings.nth(2)).toHaveText("12:30");
			await check(
				list.locator("section").first().getByRole("heading", { level: 3 }),
			).toHaveText([...ON_NOW]);
			await expectInOrder(list, [
				"On now",
				"most time left first",
				ON_NOW[0],
				"Hygiene training.",
				"SoS Lecture A1.b",
				"50 min left",
				"DE EN",
				ON_NOW[1],
				"House of Tea workshop space",
				"45 min left",
				"EN",
				ON_NOW[2],
				"M4R4R",
				"40 min left",
				"DE EN",
				ON_NOW[3],
				"Jam-Table",
				"27 min left",
				"Show 8 more on now",
				"12:10",
				"in 5 min",
				LOBBY,
				"fork",
				"1 h",
				"EN",
				"12:30",
				"in 25 min",
				RAILWAY,
				"distribute",
				"40 min",
				"EN",
			]);
			await expectLook([
				[
					headings.nth(0),
					[276, 151, null, 48],
					{ ...pixels(48, ink), "line-height": "48px" },
				],
				[headings.nth(1), [276, 597.8, null, 48], pixels(48, ink)],
				[headings.nth(2), [276, 772.3, null, 48], pixels(48, ink)],
				[headings.nth(0).locator(".."), [248, 137, 788, 70], fill(bg)],
				[list.getByText("most time left first"), null, letters(17, 400, muted)],
				[first, [248, 207, 788, 98.5], { ...CLEAR, ...edge("top", 1, line) }],
				[rows.nth(1), [248, 305.5, 788, 74.8]],
				[rows.nth(2), [248, 380.2, 788, 74.8]],
				[rows.nth(3), [248, 455, 788, 74.8]],
				[rows.nth(4), [248, 653.8, 788, 98.5]],
				[rows.nth(5), [248, 828.3, 788, 98.5]],
				[
					first.getByRole("img", { name: "Self-organized" }),
					[276, 238.7, 36, 36],
				],
				[
					face(first),
					null,
					{
						fill: rgb(TYPES.sos),
						stroke: theme === "light" ? rgb(NEAR_BLACK) : "rgba(0, 0, 0, 0)",
					},
				],
				[
					first.getByRole("heading").getByRole("button"),
					[326, 221, 390, 46.1],
					{ ...letters(18, 700, ink), "line-height": "23.04px" },
				],
				[
					first.getByText("Hygiene training."),
					[326, 270.1, null, 22.4],
					letters(16, 400, muted),
				],
				[
					first.getByText("SoS Lecture A1.b"),
					[730, 232.8, 184, 22.4],
					letters(16, 700, ink),
				],
				[first.locator(".progress-pie"), [730, 262.4, 14, 14]],
				[first.getByText("50 min left"), null, letters(16, 400, muted)],
				[first.getByText("DE EN"), [byText(869.5), 258.2, byText(44.5), 22.4]],
				[starOf(first, ON_NOW[0]), [928, 234.7, 44, 44]],
				[
					more,
					[248, 529.8, 788, 48],
					{ ...letters(16, 700, ink), ...edge("top", 1, line) },
				],
			]);
			await check(starOf(rows.nth(4), LOBBY).locator("path")).toHaveCSS(
				"fill",
				"none",
			);
			await check(starOf(rows.nth(5), RAILWAY).locator("path")).toHaveCSS(
				"fill",
				rgb(ink),
			);
			await picture(page, `list-${theme}`);
		});
	}

	test("List view, light theme: the open session's row takes the colour of its type and shows the arrow", async ({
		page,
	}) => {
		await show(page, { theme: "light", s: idOf(LOBBY) });
		const open = row(main(page), "article", LOBBY);
		const other = row(main(page), "article", RAILWAY);
		await expectLook([
			[
				open,
				[248, 653.8, 788, 98.5],
				{ ...fill(TYPES.official), ...edge("top", 1, LINE_ON_COLOUR) },
			],
			[face(open), null, { fill: rgb(PALE_FILL) }],
			[
				open.getByText("1 h", { exact: true }),
				null,
				letters(16, 400, NEAR_BLACK),
			],
			[
				open.getByRole("link", { name: `Open on the hub: ${LOBBY}` }),
				[972, null, 40, 44],
				{ opacity: "1" },
			],
			[other.getByRole("link"), null, { opacity: "0" }],
			[face(other), null, { fill: rgb(TYPES.official) }],
		]);
	});

	const ROWS = [
		["11:30", "Nomi and Co’s birthday party", "Assembly", "40 min", "komonin"],
		["11:30", "Hacking LLMs for Feminism", "Assembly", "1 h", "Hexenhaus"],
		[
			"11:30",
			ON_NOW[1],
			"Assembly",
			"1 h 20 min",
			"House of Tea workshop space",
		],
		["11:30", ON_NOW[0], "Self-organized", "1 h 25 min", "SoS Lecture A1.b"],
		["11:30", DREAM, "Assembly", "2 h", "B4/1_Workshop Space 2_round table"],
		["11:35", "Notes from AI Hell", "Official", "40 min", "distribute"],
		["11:35", FAKE_DEVS, "Official", "40 min", "modify"],
		["11:40", "They Can’t Stop the Signal", "Official", "40 min", "access"],
		["11:42", ON_NOW[3], "Assembly", "50 min", "Jam-Table"],
		["12:00", ON_NOW[2], "Assembly", "45 min", "M4R4R"],
		[
			"12:00",
			"3D-Wackelkarten & Moiré zum Selbermachen",
			"Assembly",
			"3 h 30 min",
			"B4/1_Workshop Space 2",
		],
		["12:00", "Glory Nails", "Assembly", "6 h", "B2/0_escalator"],
		["12:10", LOBBY, "Official", "1 h", "fork"],
		["12:30", RAILWAY, "Official", "40 min", "distribute"],
		[
			"12:30",
			"Reclaiming handwriting: from AI politics to Calligraphy Hacking and Humanities Maker Labs",
			"Official",
			"40 min",
			"inspect",
		],
		[
			"12:30",
			"Hangeul(Korean caligraphy) Workshop",
			"Assembly",
			"4 h",
			"B4/1_Workshop Space 1",
		],
		[
			"13:00",
			"Textile Hacking: An introduction",
			"Assembly",
			"25 min",
			"Textile Hacking Assembly",
		],
		[
			"13:00",
			"Vegan Chaos: Welcome Meet & Greet",
			"Self-organized",
			"55 min",
			"SoS Prag",
		],
		["13:00", FAIRPHONE, "Self-organized", "1 h 25 min", "SoS Lecture A1.b"],
		[
			"13:25",
			"End-to-End Encryption is not the End of the Story: Security and Privacy Issues in Signal, WhatsApp & Co.",
			"Official",
			"40 min",
			"distribute",
		],
		["13:25", SENSORS, "Official", "40 min", "inspect"],
	];
	// The rows of On now start below its heading, those of Coming up below a second one.
	const rowTop = (at: number) => 215 + 35 * at + (at < 12 ? 0 : 46);

	async function expectTable(
		page: Page,
		{
			columns,
			rows,
			headings,
		}: {
			columns: [string, number, number][];
			rows: string[][];
			headings: [string, number][];
		},
	): Promise<void> {
		const table = page.getByRole("table", { name: "Sessions on Sun 27 Dec" });
		const heads = table.locator("thead th");
		const lines = table.locator("tbody tr").filter({
			has: page.locator("[data-session]"),
		});
		await check(heads).toHaveText([
			...columns.map(([label]) => new RegExp(`^${label}`)),
			"Save and open",
		]);
		await check(heads.first()).toHaveAttribute("aria-sort", "ascending");
		for (const [at, [label, x, width]] of columns.entries()) {
			await expectLook([
				[
					heads.nth(at),
					[x, 131, width, 38],
					{ ...fill(LIGHT.bg), ...edge("bottom", 2, LIGHT.ink) },
				],
				[
					button(heads.nth(at), new RegExp(`^${label}`)),
					[at === 0 ? 276 : x, 132, null, 34],
					letters(15, 700, LIGHT.ink),
				],
			]);
		}
		for (const [name, top] of headings) {
			await expectLook([
				[
					table.getByRole("rowheader", { name, exact: true }),
					[248, top, null, 46],
					{ ...pixels(30, LIGHT.ink), "padding-left": "28px" },
				],
			]);
		}
		for (const [at, texts] of rows.entries()) {
			const line = lines.nth(at);
			await check(line.locator("th, td")).toContainText(texts);
			const repeated = at > 0 && rows[at - 1]?.[0] === texts[0];
			await expectCss(
				line.locator("td").first(),
				repeated ? letters(15, 400, LIGHT.muted) : letters(15, 700, LIGHT.ink),
			);
		}
	}

	test("Table view, light theme, no session open", async ({ page }) => {
		await show(page, { theme: "light", view: "table" }, WITHOUT_OVERLAP);
		await expectSidebar(page);
		await expectBars(page, { right: 1440, view: "Table" });
		await check(pane(page)).toHaveCount(0);
		await expectTable(page, {
			columns: [
				["Date", 248, 90.1],
				["Title", 338.1, 380.6],
				["Type", 718.8, 120.2],
				["Duration", 839, 110.2],
				["Room", 949.1, 150.3],
				["Description", 1099.4, 270.5],
			],
			headings: [
				["On now", 169],
				["Coming up", 635],
			],
			rows: ROWS,
		});
		const tea = row(main(page), "row", ON_NOW[0]);
		const cells = tea.locator("th, td");
		for (const [at, [, title]] of ROWS.entries()) {
			const line = row(main(page), "row", title as string);
			await expectBox(line, [248, rowTop(at), 1192, 35]);
		}
		await expectLook([
			[cells.first(), null, edge("bottom", 1, LIGHT.line)],
			[tea.getByRole("img", { name: "Self-organized" }), [338.1, 326, 22, 22]],
			[tea.getByText(ON_NOW[0]), [370.1, null, null, 19.5]],
			[tea.getByText(ON_NOW[0]), null, letters(15, 700, LIGHT.ink)],
			[tea.locator(".progress-pie"), [839, 330, 14, 14]],
			[cells.nth(2), null, letters(15, 400, LIGHT.ink)],
			[cells.nth(5), null, letters(15, 400, LIGHT.muted)],
			[starOf(tea, ON_NOW[0]), [1369.8, 320, 34, 34]],
		]);
		await check(cells.nth(5)).toHaveText("Hygiene training.");
		await check(
			starOf(row(main(page), "row", RAILWAY), RAILWAY).locator("path"),
		).toHaveCSS("fill", rgb(LIGHT.ink));
		await picture(page, "table");
	});

	test("Table view with the Fields panel and two tracks chosen: Format takes the place of Tags, and Subtitle is left out", async ({
		page,
	}) => {
		await show(
			page,
			{ theme: "light", view: "table" },
			{
				overlapColumn: true,
				fields: {
					show: ["date", "title", "duration", "room", "speakers", "track"],
					search: [
						"title",
						"subtitle",
						"description",
						"room",
						"speakers",
						"track",
						"host",
					],
					filter: [
						"type",
						"language",
						"duration",
						"room",
						"track",
						"recording",
					],
				},
				filters: {
					languages: { en: true, de: false, other: true },
					types: { official: true, assembly: true, sos: true, other: true },
					facets: { track: ["Hardware", "Security and Hacking"] },
					showFinished: false,
				},
			},
		);
		const side = sidebar(page);
		await button(side, /^Track ?2 chosen$/).click();
		await button(page, "Fields").click();
		const panel = page.getByRole("dialog", { name: "Fields" });
		await expect(panel).toBeVisible();

		await expectBars(page, {
			right: 1440,
			view: "Table",
			times: HOURS.filter((hour) => hour !== "16:00"),
			fieldsOpen: true,
		});
		await expectTable(page, {
			columns: [
				["Date", 248, 94.1],
				["Title", 342.1, 397.3],
				["Duration", 739.4, 115],
				["Room", 854.5, 156.8],
				["Speakers", 1011.3, 177.8],
				["Track", 1189, 177.8],
			],
			headings: [["Coming up", 169]],
			rows: [
				["12:30", RAILWAY, "40 min", "distribute"],
				["13:25", "End-to-End Encryption", "40 min", "distribute"],
				["14:20", "Key Knowledge for Model", "40 min", "distribute"],
				["14:45", "Jucheware", "40 min", "modify"],
				["15:40", "Lessons Learned", "40 min", "access"],
				["17:05", "Joy in shitty times", "40 min", "fork"],
				["17:05", "frag8", "40 min", "inspect"],
				["17:30", "I Broke Your", "40 min", "modify"],
				["18:05", "How we liberated", "40 min", "distribute"],
				["19:55", "A SpaceX Odyssey", "40 min", "distribute"],
				["19:55", "How Fil-C Makes C Memory Safe", "1 h", "fork"],
			],
		});

		const chosen = side.getByText("2 chosen");
		await expectCss(chosen, letters(16, 700, GREEN));
		// The tracks keep the order of the feed.
		const swatches: [RegExp, number, string, boolean][] = [
			[/^Hardware ?8$/, 698.8, TRACKS.hardware, true],
			[/^Chaos Community Creations ?5$/, 743.8, TRACKS.community, false],
			[/^Art, Culture and Beauty ?6$/, 795.8, TRACKS.art, false],
			[/^Ethics, Society and Politics ?9$/, 847.8, TRACKS.ethics, false],
			[/^Science ?4$/, 892.8, TRACKS.science, false],
			[/^Security and Hacking ?6$/, 930.8, TRACKS.security, true],
		];
		for (const [name, top, colour, ticked] of swatches) {
			await expectLook([
				[
					checkbox(side, name),
					[24, top, 22, 22],
					{ ...frame(4, colour), ...(ticked ? fill(colour) : CLEAR) },
				],
			]);
		}

		await expectLook([
			[
				panel,
				[964, 134, 452, 625.4],
				{ ...fill(LIGHT.field), ...frame(2, LIGHT.ink) },
			],
			[
				panel.getByRole("heading", { name: "Fields" }),
				[984, 149.2, null, 36],
				pixels(36, LIGHT.ink),
			],
		]);
		const switches: [string, number, string][] = [
			["Title", 224.4, "■■ "],
			["Date", 260.4, "■□□"],
			["Type", 296.4, "□□■"],
			["Duration", 332.4, "■□■"],
			["Room", 368.4, "■■■"],
			["Description", 404.4, "□■ "],
			["Overpap", 440.4, "□ □"],
			["Language", 514.4, "□□■"],
			["Speakers", 550.4, "■■□"],
			["Track", 586.4, "■■■"],
			["Recording", 622.4, "□□■"],
			["Format", 658.4, "□□□"],
		];
		await check(panel.getByRole("columnheader")).toHaveText([
			"Fields",
			"Show in table",
			"Search in",
			"Filter by",
		]);
		await check(panel.locator("tbody th")).toHaveText([
			"Session",
			...switches.slice(0, 7).map(([label]) => label),
			"More fields",
			...switches.slice(7).map(([label]) => label),
		]);
		for (const [label, top, marks] of switches) {
			const names = [
				`${label} as a table column`,
				`Search in ${label}`,
				`Filter by ${label}`,
			];
			await expectBox(panel.locator("tbody tr").filter({ hasText: label }), [
				966,
				top,
				448,
				36,
			]);
			for (const [at, mark] of [...marks].entries()) {
				const box = panel.getByRole("checkbox", { name: names[at] ?? "" });
				if (mark === " ") {
					await check(box).toHaveCount(0);
					continue;
				}
				await check(box).toBeChecked({ checked: mark === "■" });
				await expectLook([
					[
						box,
						[[1179, 1268.6, 1358.2][at] ?? 0, top + 7, 22, 22],
						mark === "■"
							? { ...fill(GREEN), ...frame(2, GREEN) }
							: { ...CLEAR, ...frame(2, LIGHT.muted) },
					],
				]);
			}
		}
		const underlined = {
			...letters(16, 700, LIGHT.ink),
			"text-decoration-line": "underline",
		};
		await expectLook([
			[
				panel.getByText("Session", { exact: true }),
				[966, 186.4, 448, 38],
				letters(16, 400, LIGHT.muted),
			],
			[panel.getByText("More fields"), [966, 476.4, 448, 38]],
			[
				panel.getByText("Speakers", { exact: true }),
				null,
				letters(16, 700, LIGHT.ink),
			],
			[
				panel.getByRole("columnheader", { name: "Search in" }),
				[1234.8, 136, 89.6, 50.4],
				letters(16, 700, LIGHT.ink),
			],
			[
				panel.getByTitle("Free text: use search").first(),
				null,
				letters(15, 400, LIGHT.muted),
			],
			[
				button(panel, "Search only what the table shows"),
				[974, 709.4, null, 40],
				underlined,
			],
			[button(panel, "Reset"), [null, 709.4, null, 40], underlined],
		]);
		await picture(page, "table-fields");
	});

	test("Table view, light theme, session open", async ({ page }) => {
		await show(
			page,
			{ theme: "light", view: "table", s: idOf(RAILWAY) },
			WITHOUT_OVERLAP,
		);
		await expectSidebar(page);
		await expectBars(page, { right: 1036, view: "Table" });
		await expectTable(page, {
			columns: [
				["Date", 248, 88.6],
				["Title", 336.6, 374.3],
				["Duration", 710.9, 108.3],
				["Room", 819.3, 147.7],
			],
			headings: [
				["On now", 169],
				["Coming up", 635],
			],
			rows: ROWS.map(([start, title, , duration, room]) => [
				start ?? "",
				title ?? "",
				duration ?? "",
				room ?? "",
			]),
		});
		const open = row(main(page), "row", RAILWAY);
		await expectLook([
			[open, [248, 716, 788, 35], fill(TYPES.official)],
			[open.locator("td").first(), null, edge("bottom", 1, LINE_ON_COLOUR)],
			[face(open), null, { fill: rgb(PALE_FILL) }],
			[starOf(open, RAILWAY), [967, 716, 34, 34]],
			[open.getByRole("link"), [1001, 716, 34, 34], { opacity: "1" }],
			[row(main(page), "row", LOBBY), [248, 681, 788, 35], CLEAR],
			[row(main(page), "row", LOBBY).getByRole("link"), null, { opacity: "0" }],
		]);
		await expectPane(page, {
			type: "Official talk, 40 min",
			title: RAILWAY,
			from: "12:30 to 13:10",
			state: "Starts in 25 min",
			room: "distribute",
			language: "English",
			description:
				"Building a GSM-R lab, and debunking myths about railway radio security.",
			facts: [
				["Speakers", "Katja Assaf, Jörn Sobotta"],
				["Track", "Security and Hacking"],
				["Recording", "Recorded, watch it later"],
				FORMAT,
			],
			related: [
				[
					"Next in this room",
					[
						[
							"13:25",
							"End-to-End Encryption is not the End of the Story: Security and Privacy Issues in Signal, WhatsApp & Co.",
						],
						["14:20", "Key Knowledge for Model Citizens (Lockpicking)"],
					],
				],
			],
			theme: "light",
			colour: TYPES.official,
			save: "Saved",
			closable: true,
			titleSize: 46,
			x: 1036,
			width: 404,
			titleHeight: 176.6,
			timesTop: 361,
			hubTop: 435.7,
			descriptionTop: 513.7,
			factsTop: 587.7,
			headingTops: [718],
		});
		await picture(page, "table-session-open");
	});

	interface BlockLook {
		title: string;
		column: number;
		top: number;
		height: number;
		head: string;
		speakers: string;
		track: string;
		colour: string;
		look?: "past" | "dim" | "open";
		unrecorded?: boolean;
	}
	const { ethics, art, security, hardware, community } = TRACKS;
	const ETHICS = "Ethics, Society and Politics";
	const ART = "Art, Culture and Beauty";
	const BLOCKS: BlockLook[] = [
		{
			title: "40C3: Opening Ceremony",
			column: 0,
			top: 198,
			height: 116,
			head: "11:00, 30 min",
			speakers: "tomate, LJ",
			track: "",
			colour: community,
		},
		{
			title: "They Can’t Stop the Signal",
			column: 0,
			top: 358,
			height: 156,
			head: "11:40, 15 min left",
			speakers: "Emma Best",
			track: ETHICS,
			colour: ethics,
		},
		{
			title: "Bikesharing selber hacken: Der Esel läuft",
			column: 0,
			top: 578,
			height: 156,
			head: "12:35, 40 min",
			speakers: "Gero Gerke, Lukas Liesenberg",
			track: "Hardware",
			colour: hardware,
		},
		{
			title: "Digitale Brieftaschen für alle? Wohin führt die EUDI-Wallet?",
			column: 0,
			top: 798,
			height: 236,
			head: "13:30, 1 h",
			speakers: "Bianca Kastl",
			track: ETHICS,
			colour: ethics,
		},
		{
			title: "Notes from AI Hell",
			column: 1,
			top: 338,
			height: 156,
			head: "11:35, 10 min left",
			speakers: "Chiara Kristler, Marcin Ratajczyk (Malpractice)",
			track: ART,
			colour: art,
		},
		{
			title: RAILWAY,
			column: 1,
			top: 558,
			height: 156,
			head: "12:30, 40 min",
			speakers: "Katja Assaf, Jörn Sobotta",
			track: "Security and Hacking",
			colour: security,
		},
		{
			title: LOBBY,
			column: 2,
			top: 478,
			height: 236,
			head: "12:10, 1 h",
			speakers: "Max Schrems",
			track: ETHICS,
			colour: ethics,
		},
		{
			title: "BirdGPT: Wer trainiert hier eigentlich wen?",
			column: 2,
			top: 778,
			height: 156,
			head: "13:25, 40 min",
			speakers: "Tobias Wüstefeld",
			track: ART,
			colour: art,
		},
		{
			title:
				"KI-Bullshit im Beruf - und was man als Betriebsrat dagegen tun kann",
			column: 3,
			top: 338,
			height: 156,
			head: "11:35, 10 min left",
			speakers: "tiamat",
			track: ETHICS,
			colour: ethics,
		},
		{
			title: SENSORS,
			column: 3,
			top: 778,
			height: 156,
			head: "13:25, 40 min",
			speakers: "Ömer Kulak",
			track: ETHICS,
			colour: ethics,
		},
		{
			title: FAKE_DEVS,
			column: 4,
			top: 338,
			height: 156,
			head: "11:35, 10 min left",
			speakers: "Kae",
			track: ETHICS,
			colour: ethics,
			unrecorded: true,
		},
		{
			title:
				"Graswurzel statt Gatekeeper - Wie das Chaos Wissenschaft selbst in die Hand nimmt",
			column: 4,
			top: 578,
			height: 156,
			head: "12:35, 40 min",
			speakers: "Scammo, Lana",
			track: "Chaos Community Creations",
			colour: community,
		},
		{
			title: "Blind Date mit dem Texteditor",
			column: 4,
			top: 858,
			height: 156,
			head: "13:45, 40 min",
			speakers: "Florian, Fabian",
			track: ETHICS,
			colour: ethics,
		},
	];

	async function expectGrid(
		page: Page,
		{
			theme,
			step,
			blocks,
		}: { theme: Theme; step: number; blocks: BlockLook[] },
	): Promise<void> {
		const { bg, ink, muted, line, hover } = COLOURS[theme];
		const grid = page.locator(".desktop-shell__list");
		const dark = theme === "dark";
		const width = step - 6;
		const halls = ["access", "distribute", "fork", "inspect", "modify"];
		const mark = (time: string) => grid.getByText(time, { exact: true });
		const names = grid.getByRole("heading", { level: 2 });
		await check(names).toHaveText(halls);
		for (const at of halls.keys()) {
			await expectLook([
				[
					names.nth(at),
					[325 + step * at, 131, width, 51],
					{ ...pixels(32, ink), ...edge("bottom", 3, ink) },
				],
			]);
		}
		for (const [at, time] of ["11:00", "12:00", "13:00", "14:00"].entries()) {
			await expectLook([
				[
					mark(time).locator(".."),
					[248, 196 + 240 * at, 5 * step + 74, 1],
					edge("top", 1, muted),
				],
				[mark(time), null, letters(15, 700, ink)],
			]);
		}
		for (const [at, time] of ["11:30", "12:30", "13:30"].entries()) {
			await expectLook([
				[
					mark(time).locator(".."),
					[248, 316 + 240 * at, 5 * step + 74, 1],
					edge("top", 1, line, "dashed"),
				],
				[mark(time), null, letters(15, 400, muted)],
			]);
		}
		await expectLook([
			[mark("12:05").locator(".."), [248, 455, 5 * step + 74, 3], fill(ink)],
			[
				mark("12:05"),
				[262, null, byText(56.4), 26],
				{ ...letters(15, 700, bg), ...fill(ink) },
			],
		]);

		for (const one of blocks) {
			const { title, column, top, height, head, speakers, track, colour } = one;
			const block = row(grid, "article", title);
			const body = block.locator(".plan-block__body");
			const quiet = one.look === "past" || one.look === "dim";
			const text = quiet ? muted : dark ? ink : NEAR_BLACK;
			const ground =
				one.look === "past" ? hover : one.look === "dim" ? bg : colour;
			await expectInOrder(block, [head, title, speakers, track]);
			await expectLook([
				[
					body,
					[325 + step * column, top, width, height],
					{ ...fill(dark && !quiet ? "#1a2e14" : ground), color: rgb(text) },
				],
				[
					body,
					null,
					one.look === "dim"
						? frame(1, line)
						: dark
							? edge("top", 6, colour)
							: { "border-top-width": "0px" },
				],
				[
					body,
					null,
					{
						"box-shadow":
							one.look === "open"
								? `${rgb(ink)} 0px 0px 0px 3px inset`
								: "none",
					},
				],
				[block.getByText(head), null, letters(14, 400, text)],
				[
					block.getByText(title, { exact: true }),
					null,
					{ ...letters(16, 700, text), "line-height": "19px" },
				],
				[block.getByText(speakers), null, letters(14, 400, text)],
			]);
			if (track) {
				await expectCss(
					block.getByText(track),
					letters(14, 400, dark && !quiet ? colour : text),
				);
			}
			await check(block.getByRole("img", { name: "Not recorded" })).toHaveCount(
				one.unrecorded ? 1 : 0,
			);
			const saved = SAVED.includes(idOf(title));
			await check(starOf(block, title).locator("path")).toHaveCSS(
				"fill",
				saved ? rgb(text) : "none",
			);
		}
	}

	const PLAN_TIMES = ["Now", "11:00", ...HOURS, "20:00"];

	test("Fahrplan view, light theme, German switched on, finished session pale", async ({
		page,
	}) => {
		await show(page, { theme: "light", view: "plan" }, WITH_GERMAN);
		await expectSidebar(page, { german: true, reset: true });
		await expectBars(page, {
			right: 1440,
			view: "Fahrplan",
			times: PLAN_TIMES,
		});
		await check(pane(page)).toHaveCount(0);
		await expectGrid(page, {
			theme: "light",
			step: 221,
			blocks: BLOCKS.map((block) =>
				block.title === "40C3: Opening Ceremony"
					? { ...block, look: "past" }
					: block,
			),
		});
		const signal = row(main(page), "article", "They Can’t Stop the Signal");
		await expectLook([
			[
				signal.getByText("They Can’t Stop the Signal", { exact: true }),
				[335, 388, null, 38],
			],
			[signal.getByText("Emma Best"), [335, 432, 199, 18]],
			[signal.getByText(ETHICS), [335, 488, 199, 18]],
			[starOf(signal, "They Can’t Stop the Signal"), [506, 359, 32, 32]],
		]);
		await picture(page, "fahrplan");
	});

	test("Fahrplan view, dark theme, session open, German sessions as outlines", async ({
		page,
	}) => {
		await show(page, { theme: "dark", view: "plan", s: idOf(SENSORS) });
		await expectSidebar(page);
		await expectBars(page, {
			right: 1036,
			view: "Fahrplan",
			theme: "dark",
			times: PLAN_TIMES,
		});
		const german = [
			"40C3: Opening Ceremony",
			"Bikesharing selber hacken: Der Esel läuft",
			"Digitale Brieftaschen für alle? Wohin führt die EUDI-Wallet?",
			"BirdGPT: Wer trainiert hier eigentlich wen?",
			"KI-Bullshit im Beruf - und was man als Betriebsrat dagegen tun kann",
			"Graswurzel statt Gatekeeper - Wie das Chaos Wissenschaft selbst in die Hand nimmt",
			"Blind Date mit dem Texteditor",
		];
		await expectGrid(page, {
			theme: "dark",
			step: 140.2,
			blocks: BLOCKS.map((block) => {
				if (german.includes(block.title)) return { ...block, look: "dim" };
				if (block.title === SENSORS) return { ...block, look: "open" };
				return block;
			}),
		});
		await expectPane(page, {
			type: "Official talk, 40 min",
			title: SENSORS,
			from: "13:25 to 14:05",
			state: "Starts in 1 h 20 min",
			room: "inspect",
			language: "English",
			description:
				"How sensor placement, excluded samples and switched-off data hide real pollution, and how satellites and testimony can fill the gap.",
			facts: [
				["Speakers", "Ömer Kulak"],
				["Track", ETHICS],
				["Recording", "Recorded, watch it later"],
				FORMAT,
			],
			related: [
				[
					"Next in this room",
					[
						[
							"14:20",
							"Community Accountability und der Umgang mit sexualisierter Gewalt im Chaos",
						],
						[
							"15:15",
							"Model Patients: Bias in Modellen klinischer Entscheidungsfindung",
						],
					],
				],
			],
			theme: "dark",
			colour: ethics,
			save: "Saved",
			closable: true,
			titleSize: 36,
			x: 1036,
			width: 404,
			titleHeight: 138.2,
			timesTop: 322.6,
			hubTop: 397.2,
			descriptionTop: 475.2,
			factsTop: 603.2,
			headingTops: [733.6],
		});
		await picture(page, "fahrplan-dark-session-open");
	});

	test("Fahrplan view: long words wrap inside their block instead of being cut off", async ({
		page,
	}) => {
		await show(page, { theme: "dark", view: "plan", s: idOf(SENSORS) });
		const title =
			"Model Patients: Bias in Modellen klinischer Entscheidungsfindung";
		const block = row(main(page), "article", title);
		const text = block.getByText(title, { exact: true });
		await expectCss(text, { "overflow-wrap": "anywhere" });
		await check
			.poll(() => text.evaluate((e) => e.scrollWidth - e.clientWidth))
			.toBe(0);
	});
});

test.describe("laptop, 1200 by 780", () => {
	test.skip(isWidth(1200), "drawn at 1200 by 780");

	test("List view, light theme, session open: room and time under the title, the Saved button without its word, no gap where a row has no description", async ({
		page,
	}) => {
		await show(page, { theme: "light", s: idOf(LOBBY) });
		await expectSidebar(page);
		await expectBars(page, { right: 840, view: "List", savedWord: false });
		await expectPane(page, { ...LOBBY_PANE, x: 840, width: 360 });

		const list = main(page);
		const rows = list.getByRole("article");
		const headings = list.getByRole("heading", { level: 2 });
		const first = rows.nth(0);
		const { ink, muted, line } = LIGHT;
		await check(
			list.locator("section").first().getByRole("heading", { level: 3 }),
		).toHaveText([...ON_NOW]);
		await expectLook([
			[headings.nth(0), [276, 151, null, 48], pixels(48, ink)],
			[first, [248, 207, 592, 123.8], edge("top", 1, line)],
			[rows.nth(1), [248, 330.8, 592, 98.5]],
			[rows.nth(2), [248, 429.3, 592, 98.5]],
			[rows.nth(3), [248, 527.8, 592, 75.4]],
			[rows.nth(4), [248, 727.2, 592, 123.8], fill(TYPES.official)],
			[first.getByRole("img", { name: "Self-organized" }), [276, 221, 36, 36]],
			[
				first.getByRole("heading").getByRole("button"),
				[326, 221, 392, 46.1],
				letters(18, 700, ink),
			],
			[
				first.getByText("Hygiene training."),
				[326, 270.1, null, 22.4],
				letters(16, 400, muted),
			],
			[
				first.getByText("SoS Lecture A1.b"),
				[326, 295.5, null, 22.4],
				letters(16, 700, ink),
			],
			[
				first.getByText("50 min left"),
				[null, 295.5, null, 22.4],
				letters(16, 400, muted),
			],
			[first.getByText("DE EN"), [byText(673.5), 295.5, byText(44.5), 22.4]],
			[starOf(first, ON_NOW[0]), [732, 221, 44, 44]],
			[
				button(list, "Show 8 more on now"),
				[248, 603.2, 592, 48],
				letters(16, 700, ink),
			],
			[headings.nth(1), [276, 671.2, null, 48], pixels(48, ink)],
		]);
		await picture(page, "laptop-list");
	});
});

test.describe("phone, 390 by 844", () => {
	test.skip(isWidth(390), "drawn at 390 by 844");

	async function expectPhoneFrame(page: Page, theme: Theme): Promise<void> {
		const { bg, ink, muted, line, field } = COLOURS[theme];
		const header = page.getByRole("banner");
		const saved = button(header, /^Show saved only 3$/);
		const jumps = jumpBar(page).getByRole("button");
		const bottom = page.getByRole("search");
		await expectInOrder(header, [
			"Sessions",
			"3",
			"Day 1",
			"Sun 27",
			"Day 2",
			"Mon 28",
			"Day 3",
			"Tue 29",
			"Day 4",
			"Wed 30",
		]);
		await check(jumps).toHaveText(["Now", ...HOURS]);
		await check(jumps.first()).toHaveAttribute("aria-pressed", "true");
		await check(bottom.getByRole("searchbox")).toHaveAttribute(
			"placeholder",
			"Search sessions",
		);
		await check(button(bottom, "Clear search")).toHaveCount(0);
		await expectLook([
			[page.locator("html"), null, fill(bg)],
			[header, [0, 0, 390, 122], fill(NEAR_BLACK)],
			[
				header.getByRole("img", { name: "40C3" }),
				[16, 10, 35.2, 46],
				{ color: rgb(PALE) },
			],
			[
				header.getByRole("heading", { level: 1 }),
				[61.2, 14, null, 38],
				pixels(38, DARK.ink),
			],
			[saved, [262.4, 11, 61.6, 44], letters(16, 700, DARK.ink)],
			[
				button(header, "Switch between light and dark"),
				[334, 11, 44, 44],
				{ color: rgb(DARK.ink) },
			],
			[button(header, /^Day 1/), [12, 64, 91.5, 48], pressed],
			[button(header, /^Day 2/), [103.5, 64, 91.5, 48], CLEAR],
			[button(header, /^Day 4/), [286.5, 64, 91.5, 48], CLEAR],
			[header.getByText("Day 2"), null, letters(16, 700, DARK.ink)],
			[header.getByText("Mon 28"), null, letters(14, 400, DARK.muted)],
			[
				page.locator(".phone-view-bar"),
				[0, 122, 390, 45],
				edge("bottom", 1, line),
			],
			// Only the desktop bar fades its cut edge.
			[jumpBar(page), [0, 122, 307.3, 44], { "mask-image": "none" }],
			[jumps.nth(0), [6, 122, 52.3, 44], letters(16, 700, muted)],
			[
				jumps.nth(0),
				null,
				{ "box-shadow": `${rgb(ink)} 0px -3px 0px 0px inset` },
			],
			[jumps.nth(1), [58.3, 122, 64.8, 44], { "box-shadow": "none" }],
			[button(page, "View"), [308.3, 122, 81.7, 44], letters(16, 700, ink)],
			[main(page), [0, 167, 390, 594]],
			[bottom, [0, 761, 390, 83], edge("top", 1, line)],
			[
				bottom.getByRole("searchbox"),
				[12, 772, 270.4, 50],
				{ ...letters(17, 400, ink), ...fill(field), ...frame(2, ink) },
			],
			[
				button(bottom, "Filters"),
				[290.4, 772, 87.6, 50],
				{ ...letters(16, 700, ink), ...frame(2, ink) },
			],
		]);
	}

	for (const theme of ["light", "dark"] as const) {
		test(`List view, ${theme} theme`, async ({ page }) => {
			await show(page, { theme });
			await expectPhoneFrame(page, theme);

			const { bg, ink, muted, line } = COLOURS[theme];
			const list = main(page);
			const rows = list.getByRole("article");
			const headings = list.getByRole("heading", { level: 2 });
			const first = rows.nth(0);
			await expectInOrder(list, [
				"On now",
				"most time left first",
				ON_NOW[0],
				"SoS Lecture A1.b",
				"50 min left",
				"DE EN",
				ON_NOW[1],
				"House of Tea workshop space",
				"45 min left",
				"EN",
				ON_NOW[2],
				"M4R4R",
				"40 min left",
				"DE EN",
				"Show 9 more on now",
				"12:10",
				"in 5 min",
				LOBBY,
				"fork",
			]);
			await check(list.getByText("Hygiene training.")).toHaveCount(0);
			await expectLook([
				[headings.nth(0).locator(".."), [0, 167, 390, 64], fill(bg)],
				[
					headings.nth(0),
					[16, 181, null, 42],
					{ ...pixels(42, ink), "line-height": "42px" },
				],
				[headings.nth(1), [16, 708.3, null, 42], pixels(42, ink)],
				[list.getByText("most time left first"), null, letters(16, 400, muted)],
				[first, [0, 231, 390, 145.3], edge("top", 1, line)],
				[rows.nth(1), [0, 376.3, 390, 122.8]],
				[rows.nth(2), [0, 499.1, 390, 145.3]],
				[rows.nth(3), [0, 758.3, 390, 122.8]],
				[first.getByRole("img", { name: "Self-organized" }), [16, 245, 34, 34]],
				[
					face(first),
					null,
					{
						fill: rgb(TYPES.sos),
						stroke: theme === "light" ? rgb(NEAR_BLACK) : "rgba(0, 0, 0, 0)",
					},
				],
				[face(rows.nth(1)), null, { fill: rgb(TYPES.assembly) }],
				[
					first.getByRole("heading").getByRole("button"),
					[62, 245, 266, 67.5],
					{ ...letters(18, 700, ink), "line-height": "22.5px" },
				],
				[
					first.getByText("SoS Lecture A1.b"),
					[62, 316.5, 266, 22.4],
					letters(16, 400, ink),
				],
				[first.locator(".progress-pie"), [62, 344.1, 14, 14]],
				[
					first.getByText("50 min left"),
					[83, 339.9, null, 22.4],
					letters(16, 400, muted),
				],
				[
					first.getByText("DE EN"),
					[283.5, 339.9, 44.5, 22.4],
					letters(16, 400, muted),
				],
				[starOf(first, ON_NOW[0]), [340, 237, 44, 44]],
				[
					button(list, "Show 9 more on now"),
					[0, 644.3, 390, 50],
					{ ...letters(16, 700, ink), ...edge("top", 1, line) },
				],
			]);
			await picture(page, `phone-list-${theme}`);
		});
	}

	test("Condensed view, light theme", async ({ page }) => {
		await show(page, { theme: "light", view: "table" });
		await expectPhoneFrame(page, "light");

		const { bg, ink, muted, line } = LIGHT;
		const list = main(page);
		const rows = list.getByRole("article");
		const lines: [string, string, string, string][] = [
			["11:30", "Nomi and Co’s birthday party", "komonin", "5 min left"],
			["11:30", "Hacking LLMs for Feminism", "Hexenhaus", "25 min left"],
			["11:30", ON_NOW[1], "House of Tea workshop space", "45 min left"],
			["11:30", ON_NOW[0], "SoS Lecture A1.b", "50 min left"],
			["11:30", DREAM, "B4/1_Workshop Space 2_round table", "until 13:30"],
			["11:35", "Notes from AI Hell", "distribute", "10 min left"],
			["11:35", FAKE_DEVS, "modify", "10 min left"],
			["11:40", "They Can’t Stop the Signal", "access", "15 min left"],
			["11:42", ON_NOW[3], "Jam-Table", "27 min left"],
			["12:00", ON_NOW[2], "M4R4R", "40 min left"],
		];
		await expectLook([
			[
				list.getByRole("heading", { name: "On now" }),
				[0, 167, 390, 50],
				{ ...pixels(32, ink), ...fill(bg), "padding-left": "16px" },
			],
		]);
		for (const [at, [start, title, room, when]] of lines.entries()) {
			const entry = rows.nth(at);
			const top = 217 + 56.3 * at;
			const repeated = at > 0 && lines[at - 1]?.[0] === start;
			await expectInOrder(entry, [start, title, room, when]);
			await expectLook([
				[entry, [0, top, 390, 56.3], edge("top", 1, line)],
				[
					entry.getByText(start),
					[16, top + 8, 44, 20.8],
					repeated ? letters(16, 400, muted) : letters(16, 700, ink),
				],
				[entry.locator(".citizen"), [16, top + 25.8, 22, 22]],
				[
					entry.getByRole("heading").getByRole("button"),
					[69, top + 8, 276, 20.8],
					letters(16, 700, ink),
				],
				[
					entry.getByText(room),
					[69, top + 28.8, null, 19.5],
					letters(15, 400, muted),
				],
				[entry.getByText(when), null, letters(15, 400, muted)],
			]);
			await check(entry.locator(".phone-condensed__saved")).toHaveCount(
				title === "Notes from AI Hell" ? 1 : 0,
			);
		}
		await expectBox(
			rows.nth(5).locator(".phone-condensed__saved svg"),
			[354, 506.5, 20, 20],
		);
		await picture(page, "phone-condensed");
	});

	test("Fahrplan view, light theme, German switched on", async ({ page }) => {
		await show(page, { theme: "light", view: "plan" }, WITH_GERMAN);
		await expectPhoneFrame(page, "light");

		const { bg, ink, muted, line, field } = LIGHT;
		const list = main(page);
		const ethics = "Ethics, Society and Politics";
		const german =
			"KI-Bullshit im Beruf - und was man als Betriebsrat dagegen tun kann";
		const cards = [
			{
				title: "Notes from AI Hell",
				top: 219,
				height: 92,
				start: "11:35",
				when: "10 min left",
				speakers: "Chiara Kristler, Marcin Ratajczyk (Malpractice)",
				track: "Art, Culture and Beauty",
				room: "distribute",
				colour: TRACKS.art,
			},
			{
				title: german,
				top: 319,
				height: 133.8,
				start: "11:35",
				when: "10 min left",
				speakers: "tiamat",
				track: ethics,
				room: "inspect",
				colour: TRACKS.ethics,
			},
			{
				title: FAKE_DEVS,
				top: 460.8,
				height: 133.8,
				start: "11:35",
				when: "10 min left",
				speakers: "Kae",
				track: ethics,
				room: "modify",
				colour: TRACKS.ethics,
			},
			{
				title: "They Can’t Stop the Signal",
				top: 602.5,
				height: 92,
				start: "11:40",
				when: "15 min left",
				speakers: "Emma Best",
				track: ethics,
				room: "access",
				colour: TRACKS.ethics,
			},
		];
		await check(
			list.locator("section").first().getByRole("heading", { level: 3 }),
		).toHaveText(cards.map(({ title }) => title));
		await expectLook([
			[
				list.getByRole("heading", { name: "On now" }),
				[0, 167, 390, 52],
				{ ...pixels(32, ink), ...fill(bg) },
			],
			[
				list.getByRole("heading", { name: "Coming up" }),
				[0, 702.5, 390, 52],
				pixels(32, ink),
			],
		]);
		for (const card of cards) {
			const { title, top, height, start, when, speakers, track, room } = card;
			const article = row(list, "article", title);
			await expectInOrder(article, [start, when, title, speakers, track, room]);
			await expectLook([
				[article, [10, top, 370, height], fill(field)],
				[
					article.locator(".phone-plan__time"),
					[10, top, 82, height],
					fill(card.colour),
				],
				[
					article.locator(".phone-plan__body"),
					[92, top, 288, height],
					edge("bottom", 1, line),
				],
				[
					article.getByText(start),
					[22, top + 11, 62, 22.5],
					letters(18, 700, NEAR_BLACK),
				],
				[
					article.getByText(when),
					[22, top + 33.5, 62, 37.5],
					letters(15, 400, NEAR_BLACK),
				],
				[
					article.getByRole("heading").getByRole("button"),
					null,
					{ ...letters(17, 700, ink), "line-height": "21.25px" },
				],
				[article.getByRole("heading"), [104, top + 11, 223, null]],
				[
					article.getByText(speakers),
					[104, top + height - 56, 271, 21],
					letters(15, 400, ink),
				],
				[
					article.getByText(track),
					[104, top + height - 32, null, 21],
					letters(15, 400, muted),
				],
				[article.getByText(room), null, letters(15, 700, ink)],
				[starOf(article, title), [331, top + 3, 44, 44]],
			]);
			await check(
				article.getByRole("img", { name: "Not recorded" }),
			).toHaveCount(title === FAKE_DEVS ? 1 : 0);
			await check(starOf(article, title).locator("path")).toHaveCSS(
				"fill",
				title === "Notes from AI Hell" ? rgb(ink) : "none",
			);
		}
		await picture(page, "phone-fahrplan");
	});

	test("Session details on the whole screen in the colour of the type, without a row of tags", async ({
		page,
	}) => {
		await show(page, { theme: "light", view: "table" });
		await button(main(page), DREAM).tap();
		const screen = page.getByRole("dialog", { name: "Session details" });
		const title = screen.getByRole("heading", { level: 2 });
		const overlaps = screen.getByRole("region", { name: "Overpaps" });
		const hub = screen.getByRole("link", { name: /^Open on the hub/ });
		const ink = NEAR_BLACK;
		await expectInOrder(screen, [
			"All sessions",
			"Save",
			"Assembly session, 2 h",
			DREAM,
			"11:30 to 13:30",
			"1 h 25 min left",
			"B4/1_Workshop Space 2_round table",
			"German and English",
			"Would overpap 3 saved sessions",
			"Notes from AI Hell",
			RAILWAY,
			SENSORS,
			"A collective drawing game: blindfolded, you draw images from your dreams on index cards and map them onto a shared surface.",
			"Speakers",
			"Sára Iványi, Call for Art",
			"Open on the hub",
		]);
		await check(screen.getByRole("term")).toHaveText(["Speakers"]);
		await check(overlaps).toBeVisible();
		const shift = ((await overlaps.boundingBox())?.height ?? 0) + OVERLAP_GAP;
		await expectLook([
			[screen, [0, 0, 390, 844], fill(TYPES.assembly)],
			[button(screen, "All sessions"), [8, 8, null, 44], letters(16, 700, ink)],
			[button(screen, "Save"), [null, 8, null, 44], letters(16, 700, ink)],
			[screen.locator(".citizen"), [20, 66, 84, 84]],
			[face(screen), null, { fill: rgb(PALE_FILL) }],
			[
				screen.getByText("Assembly session, 2 h"),
				[120, null, null, null],
				letters(16, 700, ink),
			],
			[title, [20, 166, 350, 44.2], pixels(46, ink)],
			[
				screen.getByText("11:30 to 13:30"),
				[20, 232.2, 167, 26.3],
				letters(21, 700, ink),
			],
			[
				screen.getByText("1 h 25 min left"),
				[20, 260.4, 167, 22.4],
				letters(16, 400, ink),
			],
			[
				screen.getByText("B4/1_Workshop Space 2_round table"),
				[203, 232.2, 167, 78.8],
				letters(21, 700, ink),
			],
			[screen.getByText("German and English"), [203, 312.9, 167, 22.4]],
			[
				screen.getByText(/^A collective drawing game/),
				[20, 357.3 + shift, 350, 81],
				letters(18, 400, ink),
			],
			[
				screen.getByRole("term"),
				[20, 458.3 + shift, 92, 21.6],
				letters(16, 400, ink),
			],
			[
				screen.getByRole("definition"),
				[122, 458.3 + shift, 248, 21.6],
				letters(16, 700, ink),
			],
			[hub.locator(".."), [0, 751, 390, 93], edge("top", 1, LINE_ON_COLOUR)],
			[
				hub,
				[20, 764, 350, 56],
				{ ...letters(18, 700, PALE_FILL), ...fill(ink) },
			],
		]);
		await picture(page, "phone-session");
	});

	test("Filters over the list, light theme", async ({ page }) => {
		await show(page, { theme: "light" });
		await button(page, "Filters").tap();
		const sheet = page.getByRole("dialog", { name: "Filters" });
		const { bg, ink, muted, line } = LIGHT;
		const facet = (label: string) =>
			button(sheet, new RegExp(`^${label} ?Any$`));
		const showButton = button(sheet, "Show 45 sessions");
		await expectInOrder(sheet, [
			"Filters",
			"Language",
			"English44",
			"German33",
			"Other / unspecified2",
			"Type",
			"Official39",
			"Assembly16",
			"Self-organized7",
			"Other4",
			"Duration",
			"Any",
			"Room",
			"Any",
			"Track",
			"Any",
			"Recording",
			"Any",
			"Show finished sessions",
			"Show 45 sessions",
		]);
		await check(button(sheet, "Reset filters")).toHaveCount(0);
		const ticked = { ...fill(GREEN), ...frame(2, GREEN) };
		const empty = { ...CLEAR, ...frame(2, muted) };
		await expectLook([
			[sheet, [0, 64, 390, 780], fill(bg)],
			[
				sheet.getByRole("heading", { level: 2 }),
				[16, 78, null, 42],
				pixels(42, ink),
			],
			[
				sheet.getByRole("heading", { name: "Language" }),
				[16, 126, 358, 22.4],
				letters(16, 700, ink),
			],
			[checkbox(sheet, /^English/), [16, 161.4, 22, 22], ticked],
			[checkbox(sheet, /^German/), [16, 205.4, 22, 22], empty],
			[
				checkbox(sheet, /^Other \/ unspecified ?2/),
				[16, 249.4, 22, 22],
				ticked,
			],
			[
				sheet.getByText("English"),
				[46, 161.2, null, 22.4],
				letters(16, 400, ink),
			],
			[sheet.getByText("44"), null, letters(16, 400, muted)],
			[
				sheet.getByRole("heading", { name: "Type" }),
				[16, 294.4, 358, 22.4],
				letters(16, 700, ink),
			],
			[checkbox(sheet, /^Official/), [16, 329.8, 22, 22], ticked],
			[checkbox(sheet, /^Assembly/), [16, 373.8, 22, 22], ticked],
			[checkbox(sheet, /^Self-organized/), [16, 417.8, 22, 22], ticked],
			[checkbox(sheet, /^Other ?4/), [16, 461.8, 22, 22], ticked],
			[sheet.locator(".citizen").nth(0), [46, 327.8, 26, 26]],
			[face(sheet), null, { fill: rgb(GREEN), stroke: rgb(NEAR_BLACK) }],
			[
				sheet.locator(".filter-facets"),
				[4, 504.8, 382, 189],
				edge("top", 1, line),
			],
			[facet("Duration"), [4, 509.8, 382, 46]],
			[facet("Room"), [4, 555.8, 382, 46]],
			[facet("Track"), [4, 601.8, 382, 46]],
			[facet("Recording"), [4, 647.8, 382, 46]],
			[sheet.getByText("Duration"), null, letters(16, 700, ink)],
			[sheet.getByText("Any").first(), null, letters(16, 400, muted)],
			[checkbox(sheet, /^Show finished sessions/), [16, 710.8, 22, 22], empty],
			[showButton.locator(".."), [0, 757, 390, 87], edge("top", 1, line)],
			[
				showButton,
				[16, 768, 358, 54],
				{ ...letters(18, 700, NEAR_BLACK), ...fill(GREEN) },
			],
		]);
		// The dimmed page above the sheet.
		await check
			.poll(() =>
				sheet.evaluate(
					(dialog) => getComputedStyle(dialog, "::backdrop").backgroundColor,
				),
			)
			.toBe("rgba(3, 18, 2, 0.6)");
		await picture(page, "phone-filters");
	});
});
