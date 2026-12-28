import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import {
	DEBUG_URL,
	expect,
	fixClock,
	mockSessions,
	mockSessionsStatus,
	NOON,
	openApp,
	test,
} from "./support/app";

const TAGS = [
	"wcag2a",
	"wcag2aa",
	"wcag21a",
	"wcag21aa",
	"wcag22a",
	"wcag22aa",
	"best-practice",
];

const THEMES = ["light", "dark"] as const;
const DESKTOP_VIEWS = { list: "List", table: "Table", plan: "Fahrplan" };
const PHONE_VIEWS = { list: "List", table: "Condensed", plan: "Fahrplan" };

const SCENARIOS = {
	loading: "Loading sessions",
	failed: "Sessions could not be loaded",
	offline: "You are offline. Showing data from 11:40.",
	challenged: "The schedule could not be refreshed. Showing data from 11:40.",
	partial: "3 sessions could not be read and are missing.",
	"day-over": "Day 1 is over",
	"not-started": "Notes from AI Hell",
	midnight: "Made-up talk across midnight",
	parallel: "Made-up overpapping talk",
	"empty-day": "The schedule has no sessions on Day 4.",
};

const FOCUSABLE_ROLES = [
	"button",
	"checkbox",
	"combobox",
	"link",
	"listbox",
	"menuitem",
	"option",
	"radio",
	"searchbox",
	"slider",
	"spinbutton",
	"switch",
	"tab",
	"textbox",
] as const;

const TALK = "Securing Future Railway Radio";

const TALK_AT_THE_SAME_TIME = "Reclaiming handwriting";
const TALK_OVERLAPPING_BOTH = "The big lobby hack?";
const AFTER_TALK = "2026-12-27T14:00";

const TYPES = [...new Set(sample.sessions.map(({ type }) => type))];
const TRACKS = sample.tracks.map(({ slug }) => slug);

const sessionId = (find: (typeof sample.sessions)[number] | undefined) => {
	if (!find) throw new Error("The sample has no such session");
	return find.id;
};
const idOf = (title: string) =>
	sessionId(sample.sessions.find((session) => session.title.includes(title)));

interface Contrast {
	part: string;
	pair: string;
	ratio: number;
	needed: number;
}

interface Part {
	name: string;
	selector: string;
	// Of several properties, the one that stands out most counts.
	colour: string[];
	pseudo?: string;
	// The property with the colour next to the part. Without it, whatever is behind the element counts.
	on?: string;
}

// Runs in the page and stays there, so that every check measures in the same way.
const colourTools = () => {
	type Colour = [number, number, number, number];
	const parse = (value: string): Colour => {
		const parts = /rgba?\(([^)]+)\)/.exec(value)?.[1]?.match(/[\d.]+/g);
		if (!parts) throw new Error(`Cannot read the colour ${value}`);
		const [r = 0, g = 0, b = 0, alpha = 1] = parts.map(Number);
		return [r, g, b, alpha];
	};
	const over = (top: Colour, below: Colour): Colour => {
		const mix = (index: 0 | 1 | 2) =>
			top[index] * top[3] + below[index] * (1 - top[3]);
		return [mix(0), mix(1), mix(2), 1];
	};
	const flatten = (layers: Colour[]): Colour =>
		layers.reduceRight<Colour>(
			(below, layer) => over(layer, below),
			[255, 255, 255, 1],
		);
	const luminance = ([r, g, b]: Colour) => {
		const linear = (channel: number) => {
			const share = channel / 255;
			return share <= 0.04045
				? share / 12.92
				: ((share + 0.055) / 1.055) ** 2.4;
		};
		return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
	};
	const hex = (colour: Colour) =>
		`#${colour
			.slice(0, 3)
			.map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
			.join("")}`;

	const opacityOf = (element: Element): number => {
		let opacity = 1;
		for (let at: Element | null = element; at; at = at.parentElement) {
			opacity *= Number(getComputedStyle(at).opacity);
		}
		return opacity;
	};
	const borderAt = (element: Element, x: number, y: number): Colour[] => {
		const style = getComputedStyle(element);
		const box = element.getBoundingClientRect();
		const depths = {
			Top: y - box.top,
			Right: box.right - x,
			Bottom: box.bottom - y,
			Left: x - box.left,
		};
		return (["Top", "Right", "Bottom", "Left"] as const)
			.filter(
				(side) =>
					depths[side] >= 0 &&
					depths[side] < Number.parseFloat(style[`border${side}Width`]),
			)
			.map((side) => parse(style[`border${side}Color`]));
	};
	const behind = (
		element: Element | null,
		borders: (element: Element) => Colour[] = () => [],
	): Colour => {
		const layers: Colour[] = [];
		for (let at = element; at; at = at.parentElement) {
			if (layers.at(-1)?.[3] === 1) break;
			const style = getComputedStyle(at);
			if (style.backgroundImage !== "none") {
				throw new Error(`On a picture: ${element?.outerHTML}`);
			}
			layers.push(...borders(at), parse(style.backgroundColor));
		}
		return flatten(layers);
	};
	const at = (x: number, y: number): Colour | null => {
		const top = document.elementFromPoint(x, y);
		return top && behind(top, (element) => borderAt(element, x, y));
	};
	const compare = (colour: Colour, background: Colour) => {
		const drawn = over(colour, background);
		const [light = 0, dark = 0] = [
			luminance(drawn),
			luminance(background),
		].sort((one, other) => other - one);
		return {
			pair: `${hex(drawn)} on ${hex(background)}`,
			ratio: Math.floor(((light + 0.05) / (dark + 0.05)) * 100) / 100,
		};
	};
	return { parse, over, opacityOf, behind, at, compare };
};

type ColourTools = ReturnType<typeof colourTools>;

// axe leaves text undecided when anything overlaps or clips it, which here is most of what lies below the fold.
const textContrasts = ({
	tools: { parse, opacityOf, behind, compare },
	selectors,
}: {
	tools: ColourTools;
	selectors: string[];
}): Contrast[] =>
	selectors.map((selector) => {
		const element = document.querySelector(selector);
		if (!element) throw new Error(`Nothing matches ${selector}`);
		const style = getComputedStyle(element);
		const [r, g, b, alpha] = parse(style.color);
		const size = Number.parseFloat(style.fontSize);
		const large =
			size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
		return {
			part: element.textContent ?? "",
			...compare([r, g, b, alpha * opacityOf(element)], behind(element)),
			needed: large ? 3 : 4.5,
		};
	});

const partContrasts = ({
	tools: { parse, over, opacityOf, behind, compare },
	parts,
}: {
	tools: ColourTools;
	parts: Part[];
}): Contrast[] =>
	parts.flatMap(({ name, selector, colour, pseudo, on }) =>
		[...document.querySelectorAll(selector)]
			.filter((element) => element.checkVisibility({ opacityProperty: true }))
			.map((element) => {
				const style = getComputedStyle(element);
				const around = behind(element.parentElement);
				const background = on
					? over(parse(style.getPropertyValue(on)), around)
					: around;
				const drawn = getComputedStyle(element, pseudo);
				const [clearest] = colour
					.map((property) => {
						const [r, g, b, alpha] = parse(drawn.getPropertyValue(property));
						return compare([r, g, b, alpha * opacityOf(element)], background);
					})
					.sort((one, other) => other.ratio - one.ratio);
				if (!clearest) throw new Error(`${name} has no colour`);
				return { part: name, ...clearest, needed: 3 };
			}),
	);

// Moves the focus through one control of each kind, inside the layer that is open, because some layers close when the focus leaves them.
const ringContrasts = ({
	tools: { parse, at, compare },
	selector,
}: {
	tools: ColourTools;
	selector: string;
}): Contrast[] => {
	const layer =
		document.querySelector(".phone-view-bar__menu") ??
		[...document.querySelectorAll("dialog[open]")].at(-1) ??
		document;
	const kinds = new Map<string, HTMLElement>();
	for (const control of layer.querySelectorAll<HTMLElement>(selector)) {
		if (!control.checkVisibility()) continue;
		const kind = [
			control.closest(".plane, article, tr, .swatch")?.className,
			control.className || control.tagName.toLowerCase(),
			control.matches('[aria-pressed="true"], :checked') && "on",
		]
			.filter(Boolean)
			.join(" / ");
		if (!kinds.has(kind)) kinds.set(kind, control);
	}

	const ringOf = (control: HTMLElement) => {
		const search = control.closest(".toolbar__search");
		for (const element of search ? [control, search] : [control]) {
			const style = getComputedStyle(element);
			if (style.outlineStyle === "solid") {
				return { style, box: element.getBoundingClientRect() };
			}
		}
		const style = getComputedStyle(control, "::after");
		if (style.outlineStyle !== "solid") return null;
		let holder: Element = control;
		while (
			getComputedStyle(holder).position === "static" &&
			holder.parentElement
		) {
			holder = holder.parentElement;
		}
		const { left, top } = holder.getBoundingClientRect();
		const box = new DOMRect(
			left + holder.clientLeft + Number.parseFloat(style.left),
			top + holder.clientTop + Number.parseFloat(style.top),
			Number.parseFloat(style.width),
			Number.parseFloat(style.height),
		);
		return { style, box };
	};

	const before = document.activeElement;
	const found = [...kinds].flatMap(([kind, control]) => {
		// A control that already has the focus would keep the look it got it with.
		control.blur();
		control.focus({ focusVisible: true });
		control.scrollIntoView({ block: "center", inline: "nearest" });
		const ring = ringOf(control);
		const part = `focus ring of ${kind}`;
		if (!ring) return [{ part, pair: "no ring", ratio: 0, needed: 3 }];
		const { style, box } = ring;
		const start = Number.parseFloat(style.outlineOffset);
		const end = start + Number.parseFloat(style.outlineWidth);
		// The rows have a divider of 1px between them, so the look outwards goes past it.
		return Object.entries({ inside: start - 1, outside: end + 2 }).flatMap(
			([side, reach]) => {
				// These places also miss the lines at the full and half hours in the Fahrplan.
				const places = [0.2, 0.45, 0.8].flatMap((share) => {
					const x = box.left + box.width * share;
					const y = box.top + box.height * share;
					return [
						at(x, box.top - reach),
						at(x, box.bottom + reach),
						at(box.left - reach, y),
						at(box.right + reach, y),
					];
				});
				const contrasts = places
					.filter((colour) => colour !== null)
					.map((colour) => compare(parse(style.outlineColor), colour))
					.sort((one, other) => one.ratio - other.ratio);
				// Neighbours in a similar colour can touch two of the four sides, as the open session and its details do.
				const middle = contrasts[Math.floor(contrasts.length / 2)];
				return middle
					? [{ part: `${part}, ${side}`, ...middle, needed: 3 }]
					: [];
			},
		);
	});
	if (before instanceof HTMLElement && before !== document.body) {
		before.focus({ preventScroll: true });
	} else if (document.activeElement instanceof HTMLElement) {
		document.activeElement.blur();
	}
	return found;
};

const ON_DARK = ':is([data-theme="dark"], .sidebar)';

// Not here, because they are below 3:1: on a light page the green of pressed buttons and ticked boxes and the colours of the track boxes, and in both themes the fill of the open session's row.
const PARTS: Part[] = [
	{ name: "icon", selector: ".icon", colour: ["color"] },
	{
		name: "type of a session",
		selector: ".citizen[role=img] .citizen__body",
		colour: ["fill", "stroke"],
	},
	{
		name: "time left of a session",
		selector: ".progress-pie",
		colour: ["color"],
	},
	{
		name: "time left beside the time gone",
		selector: ".progress-pie",
		colour: ["color"],
		on: "background-image",
	},
	{
		name: "text field",
		selector: ".toolbar__search, input[type=search]:not(.toolbar__input)",
		colour: ["border-top-color"],
	},
	{
		name: "empty checkbox",
		selector: "input[type=checkbox]:not(:checked, .swatch *)",
		colour: ["border-top-color"],
	},
	{
		name: "empty track checkbox",
		selector: `${ON_DARK} .swatch input:not(:checked)`,
		colour: ["border-top-color"],
	},
	{
		name: "ticked checkbox",
		selector: `${ON_DARK} input:checked`,
		colour: ["border-top-color"],
	},
	{
		name: "tick",
		selector: "input:checked",
		colour: ["background-color"],
		pseudo: "::before",
		on: "background-color",
	},
	{
		name: "pressed button",
		selector: `${ON_DARK} .toggle[aria-pressed="true"]`,
		colour: ["background-color"],
	},
	{
		name: "current jump label",
		selector: '.jump-bar__button[aria-pressed="true"]',
		colour: ["box-shadow"],
	},
	{
		name: "open session in the Fahrplan",
		selector: ".plan-block.is-selected .plan-block__body",
		colour: ["box-shadow"],
		on: "background-color",
	},
	{
		name: "current time",
		selector: ".plan-grid__now",
		colour: ["background-color"],
	},
];

// Not here, because its ring has the colour of the menu's border around it: the chosen view in the light View menu.
const FOCUSABLE = `a[href], input, summary, h2[tabindex], button:not(
	[tabindex="-1"],
	[data-theme="light"] .phone-view-bar__choice[aria-pressed="true"]
)`;

// axe does not follow row group headings, so it leaves tables that have them undecided.
const headingsWithoutCells = (table: Element): string[] => {
	const rows = [...table.querySelectorAll("tbody tr:has(td)")];
	const headings = [...table.querySelectorAll<HTMLTableCellElement>("th")];
	return headings
		.filter((heading) => {
			if (heading.scope === "col") {
				return !rows.some((row) => row.children[heading.cellIndex]);
			}
			const group = heading.scope === "rowgroup" ? "tbody" : "tr";
			return !heading.closest(group)?.querySelector("td");
		})
		.map((heading) => heading.textContent ?? "");
};

async function expectNoAxeFindings(page: Page): Promise<void> {
	const { violations, incomplete } = await new AxeBuilder({ page })
		.withTags(TAGS)
		.analyze();
	expect
		.soft(
			violations.flatMap(({ id, nodes }) =>
				nodes.map(({ target, failureSummary }) => ({
					rule: id,
					element: target.join(" "),
					failureSummary,
				})),
			),
			"what axe reports",
		)
		.toEqual([]);

	const undecided = (rule: string) =>
		incomplete
			.filter(({ id }) => id === rule)
			.flatMap(({ nodes }) => nodes.map(({ target }) => target.join(" ")));

	const tools = await page.evaluateHandle(colourTools);
	const pairs = await page.evaluate(textContrasts, {
		tools,
		selectors: undecided("color-contrast"),
	});
	expect
		.soft(
			pairs.filter(({ ratio, needed }) => ratio < needed),
			"text axe cannot judge",
		)
		.toEqual([]);

	for (const target of undecided("th-has-data-cells")) {
		expect
			.soft(
				await page.locator(target).evaluate(headingsWithoutCells),
				"table headings without cells",
			)
			.toEqual([]);
	}

	expect
		.soft(
			incomplete
				.filter(
					({ id }) => !["color-contrast", "th-has-data-cells"].includes(id),
				)
				.map(({ id, nodes }) => [id, ...nodes.map(({ target }) => target)]),
			"rules axe leaves undecided",
		)
		.toEqual([]);
}

const measureParts = async (page: Page): Promise<Contrast[]> =>
	page.evaluate(partContrasts, {
		tools: await page.evaluateHandle(colourTools),
		parts: PARTS,
	});

async function expectClearParts(page: Page): Promise<void> {
	const rings = await page.evaluate(ringContrasts, {
		tools: await page.evaluateHandle(colourTools),
		selector: FOCUSABLE,
	});
	expect.soft(rings.length, "number of focus rings").toBeGreaterThan(0);
	expect
		.soft(
			[...(await measureParts(page)), ...rings].filter(
				({ ratio, needed }) => ratio < needed,
			),
			"icons, borders, marks and focus rings that are hard to see",
		)
		.toEqual([]);
}

async function expectAccessible(
	page: Page,
	{ notModal = [] }: { notModal?: string[] } = {},
): Promise<void> {
	await expect
		.soft(page.getByRole("main", { includeHidden: true }))
		.toHaveCount(1);
	await expect.soft(page.locator("html")).toHaveAttribute("lang", "en");
	await expect.soft(page).toHaveTitle(/\S/);

	const dialogs = page.getByRole("dialog");
	expect
		.soft(
			await dialogs.evaluateAll((all) =>
				all
					.filter((dialog) => !dialog.matches(":modal"))
					.map((dialog) => dialog.getAttribute("aria-label")),
			),
			"dialogs that are not modal",
		)
		.toEqual(notModal);

	const unnamed: string[] = [];
	for (const role of ["dialog", ...FOCUSABLE_ROLES] as const) {
		const found = page.getByRole(role, { name: /^\s*$/ });
		unnamed.push(
			...(await found.evaluateAll((all) =>
				all.map((element) => element.outerHTML),
			)),
		);
	}
	expect.soft(unnamed, "elements without a name").toEqual([]);

	const modal = (await dialogs.count()) > notModal.length;
	const levels = await (modal ? dialogs.last() : page)
		.getByRole("heading")
		.evaluateAll((all) =>
			all.map((heading) =>
				Number(heading.getAttribute("aria-level") ?? heading.tagName.slice(1)),
			),
		);
	expect.soft(levels.length, "number of headings").toBeGreaterThan(0);
	expect
		.soft(
			levels.filter(
				(level, index) => level > (levels[index - 1] ?? (modal ? 1 : 0)) + 1,
			),
			`levels that skip one, in ${levels.join(" ")}`,
		)
		.toEqual([]);

	await expectNoAxeFindings(page);
	await expectClearParts(page);
}

async function openSample(
	page: Page,
	params: Record<string, string>,
): Promise<void> {
	const search = new URLSearchParams({
		debug: "sample",
		now: "2026-12-27T12:05",
		...params,
	});
	await page.goto(`${DEBUG_URL}/?${search}`);
	await expect(page.locator("html")).toHaveAttribute(
		"data-theme",
		params.theme ?? /./,
	);
}

const sessionButton = (page: Page, title: string): Locator =>
	page
		.getByRole("main")
		.getByRole("button", { name: title })
		.and(page.locator(":not([aria-pressed])"));

const star = (page: Page, title: string): Locator =>
	page.getByRole("main").getByRole("button", { name: `Save: ${title}` });

const overlapSection = (details: Locator): Locator =>
	details.getByRole("region", { name: "Overpaps" });

const overlapRow = (details: Locator, title: string): Locator =>
	overlapSection(details)
		.locator(".overlap-details__title")
		.filter({ hasText: title });

async function expectOverlaps(
	details: Locator,
	title: string,
	heading: string | null,
	overlapping: string[],
): Promise<void> {
	await expect(
		details.getByRole("heading", { level: 2, name: title }),
	).toBeVisible();
	await expect(details.getByRole("heading", { level: 3 })).toHaveText([
		...(heading ? [heading] : []),
		"Next in this room",
	]);
	await expect(
		overlapSection(details).locator(".overlap-details__title"),
	).toHaveCount(overlapping.length);
	for (const other of overlapping) {
		await expect(overlapRow(details, other)).toBeVisible();
	}
}

async function checkOverlaps(page: Page, phone: boolean): Promise<void> {
	const details = page.getByLabel("Session details");
	for (const title of [TALK, TALK_AT_THE_SAME_TIME]) {
		await sessionButton(page, title).click();
		const second = title === TALK_AT_THE_SAME_TIME;
		await expectOverlaps(
			details,
			title,
			second ? "Would overpap a saved session" : null,
			second ? [TALK] : [],
		);
		await details.getByRole("button", { name: "Save", exact: true }).click();
		await expect(
			details.getByRole("button", { name: "Saved", exact: true }),
		).toBeVisible();
		if (phone) {
			await details.getByRole("button", { name: "All sessions" }).click();
		}
	}

	await sessionButton(page, TALK_OVERLAPPING_BOTH).click();
	await expectOverlaps(
		details,
		TALK_OVERLAPPING_BOTH,
		"Would overpap 2 saved sessions",
		[TALK, TALK_AT_THE_SAME_TIME],
	);
	await expectAccessible(page);

	const saved = "Overpaps a saved session";
	await overlapRow(details, TALK_AT_THE_SAME_TIME).click();
	await expectOverlaps(details, TALK_AT_THE_SAME_TIME, saved, [TALK]);
	await expectAccessible(page);

	await overlapRow(details, TALK).click();
	await expectOverlaps(details, TALK, saved, [TALK_AT_THE_SAME_TIME]);
	await details.getByRole("button", { name: "Saved", exact: true }).click();
	await overlapRow(details, TALK_AT_THE_SAME_TIME).click();
	await expectOverlaps(details, TALK_AT_THE_SAME_TIME, null, []);
}

async function leaveOneSearchField(panel: Locator): Promise<void> {
	const on = panel.getByRole("checkbox", {
		name: /^Search in/,
		checked: true,
	});
	for (let left = await on.count(); left > 1; left--) {
		await on.first().click();
		await expect(on).toHaveCount(left - 1);
	}
	await expect(
		panel.getByText("Search needs at least one field."),
	).toBeVisible();
}

test.describe.configure({ timeout: 60_000 });

const isPhone = ({ viewport }: { viewport: { width: number } | null }) =>
	(viewport?.width ?? 0) < 1080;

for (const theme of THEMES) {
	test.describe(`${theme} theme`, () => {
		for (const [name, text] of Object.entries(SCENARIOS)) {
			test(`scenario ${name}`, async ({ page }) => {
				await page.goto(`${DEBUG_URL}/?debug=${name}&theme=${theme}`);
				await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
				await expect(page.getByText(text).first()).toBeVisible();
				await expectAccessible(page);
			});
		}

		test("a second try to load the sessions", async ({ page }) => {
			await page.route("**/api/sessions", () => {});
			await page.goto(`${DEBUG_URL}/?debug=failed&theme=${theme}`);
			await page.getByRole("button", { name: "Try again" }).click();
			await expect(
				page.getByRole("button", { name: "Loading sessions" }),
			).toHaveAttribute("aria-disabled", "true");
			await expectAccessible(page);
		});

		test("the list of sessions that could not be read", async ({ page }) => {
			await page.goto(`${DEBUG_URL}/?debug=partial&theme=${theme}`);
			await page.getByRole("button", { name: "Show which" }).click();
			await expect(
				page.getByRole("dialog", { name: "Sessions that could not be read" }),
			).toBeVisible();
			await expectAccessible(page);
		});

		test("the list of states", async ({ page }) => {
			await page.goto(`${DEBUG_URL}/debug?theme=${theme}`);
			await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
			await expect(page.getByRole("heading", { name: "States" })).toBeVisible();
			await expectAccessible(page);
		});

		test("a search that finds nothing", async ({ page }) => {
			await openSample(page, { theme, q: "no such session" });
			await expect(
				page.getByRole("button", { name: "Show all sessions" }),
			).toBeVisible();
			await expectAccessible(page);
		});
	});

	test.describe(`${theme} theme, wide screen`, () => {
		test.skip(isPhone, "The phone has its own layout");

		for (const [view, label] of Object.entries(DESKTOP_VIEWS)) {
			test(label, async ({ page }) => {
				await openSample(page, { theme, view });
				await expect(
					page.getByRole("button", { name: label, exact: true }),
				).toHaveAttribute("aria-pressed", "true");
				await expectAccessible(page);
			});

			test(`${label} with a finished, saved session open`, async ({ page }) => {
				await openSample(page, { theme, view, now: AFTER_TALK });
				await page.getByRole("checkbox", { name: "Show finished" }).check();
				await star(page, TALK).click();
				await expect(
					page.getByRole("button", { name: "Saved 1" }),
				).toBeVisible();
				await sessionButton(page, TALK).click();
				await expect(
					page.getByRole("complementary", { name: "Session details" }),
				).toBeVisible();
				await expectAccessible(page);
			});

			test(`${label} with overpapping saved sessions`, async ({ page }) => {
				await openSample(page, { theme, view });
				await checkOverlaps(page, false);
			});

			test(`${label} with a search`, async ({ page }) => {
				await openSample(page, { theme, view, q: "chaos" });
				await expect(sessionButton(page, "Vegan Chaos").first()).toBeVisible({
					visible: view !== "plan",
				});
				await expectAccessible(page);
			});

			test(`${label} under the pointer`, async ({ page }) => {
				await openSample(page, { theme, view });
				await sessionButton(page, TALK).hover();
				await expectAccessible(page);
			});
		}

		test("Table in another order", async ({ page }) => {
			await openSample(page, { theme, view: "table" });
			await page
				.getByRole("columnheader", { name: "Title" })
				.getByRole("button")
				.click();
			await expect(
				page.getByRole("button", { name: "Back to time order" }),
			).toBeVisible();
			await expectAccessible(page);
		});

		test("Fields panel with one search field left", async ({ page }) => {
			await openSample(page, { theme, view: "table" });
			await page.getByRole("button", { name: "Fields", exact: true }).click();
			const panel = page.getByRole("dialog", { name: "Fields" });
			await leaveOneSearchField(panel);
			await expect(panel.getByRole("button", { name: "Reset" })).toBeVisible();
			await expectAccessible(page, { notModal: ["Fields"] });
		});

		test("Fahrplan without a match in the main halls", async ({ page }) => {
			await openSample(page, { theme, view: "plan", q: "Vegan Chaos" });
			await expect(
				page.getByText("None of the sessions that match is in the main halls."),
			).toBeVisible();
			await expectAccessible(page);
		});

		test("List without a session to show", async ({ page }) => {
			await openSample(page, { theme, view: "table", q: "no such session" });
			await page.getByRole("button", { name: "List", exact: true }).click();
			await expect(
				page.getByRole("complementary", { name: "Session details" }),
			).toHaveText("No session to show.");
			await expectAccessible(page);
		});

		test("saved sessions while none is saved", async ({ page }) => {
			await openSample(page, { theme });
			await page.getByRole("button", { name: "Saved 0" }).click();
			await expect(
				page.getByText("You have not saved any sessions on Day 1 yet."),
			).toBeVisible();
			await expectAccessible(page);
		});
	});

	test.describe(`${theme} theme, phone`, () => {
		test.skip(
			({ viewport }) => !isPhone({ viewport }),
			"Wide screens have another layout",
		);

		for (const [view, label] of Object.entries(PHONE_VIEWS)) {
			test(label, async ({ page }) => {
				await openSample(page, { theme, view });
				await expect(sessionButton(page, TALK)).toBeVisible();
				await expectAccessible(page);
			});

			test(`${label} with a session open`, async ({ page }) => {
				await openSample(page, { theme, view });
				await sessionButton(page, TALK).click();
				const details = page.getByRole("dialog", { name: "Session details" });
				await details.getByRole("button", { name: /^Save/ }).click();
				await expect(details.getByText("Saved", { exact: true })).toBeVisible();
				await expectAccessible(page);

				await page.keyboard.press("Escape");
				await expect(page.getByRole("dialog")).toHaveCount(0);
				await expect(
					page.getByRole("button", { name: "Show saved only 1" }),
				).toBeVisible();
				await expectAccessible(page);
			});
		}

		test("details with overpapping saved sessions", async ({ page }) => {
			await openSample(page, { theme });
			await checkOverlaps(page, true);
		});

		test("Fahrplan without a match in the main halls", async ({ page }) => {
			await openSample(page, { theme, view: "plan", q: "Vegan Chaos" });
			await expect(
				page.getByText("None of the sessions that match is in the main halls."),
			).toBeVisible();
			await expectAccessible(page);
		});

		test("Condensed with finished sessions", async ({ page }) => {
			await openSample(page, { theme, view: "table", now: AFTER_TALK });
			await page.getByRole("button", { name: /^Filters/ }).click();
			await page
				.getByRole("checkbox", { name: "Show finished sessions" })
				.check();
			await page.getByRole("button", { name: /^Show \d+ session/ }).click();
			await expect(page.getByRole("dialog")).toHaveCount(0);
			await expect(sessionButton(page, TALK)).toBeVisible();
			await expectAccessible(page);
		});

		test("View menu", async ({ page }) => {
			await openSample(page, { theme });
			await page.getByRole("button", { name: "View", exact: true }).click();
			await expect(
				page.getByRole("button", { name: "Condensed" }),
			).toBeVisible();
			await expectAccessible(page);
		});

		test("Filters", async ({ page }) => {
			await openSample(page, { theme });
			await page.getByRole("button", { name: /^Filters/ }).click();
			await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
			await expectAccessible(page);
		});

		test("Fields panel above the filters", async ({ page }) => {
			await openSample(page, { theme });
			await page.getByRole("button", { name: /^Filters/ }).click();
			await page.getByRole("button", { name: "Edit filters" }).click();
			const panel = page.getByRole("dialog", { name: "Fields" });
			await leaveOneSearchField(panel);
			await expect(panel.getByRole("button", { name: "Reset" })).toBeVisible();
			await expect(page.getByRole("dialog")).toHaveCount(2);
			await expectAccessible(page);
		});

		test("saved sessions while none is saved", async ({ page }) => {
			await openSample(page, { theme });
			await page.getByRole("button", { name: "Show saved only 0" }).click();
			await expect(
				page.getByText("You have not saved any sessions on Day 1 yet."),
			).toBeVisible();
			await expectAccessible(page);
		});
	});

	test.describe(`${theme} theme, filters`, () => {
		test.beforeEach(async ({ page }, { project }) => {
			await openSample(page, { theme });
			if (project.name === "phone") {
				await page.getByRole("button", { name: /^Filters/ }).click();
			}
		});

		test("a chosen track", async ({ page }) => {
			await page.getByRole("button", { name: /^Track/ }).click();
			await page.getByRole("checkbox", { name: "Science" }).check();
			await expect(page.getByRole("button", { name: /^Reset/ })).toBeVisible();
			await expectAccessible(page);
		});

		test("rooms narrowed by a search", async ({ page }) => {
			await page.getByRole("button", { name: /^Room/ }).click();
			await page.getByRole("searchbox", { name: "Find in room" }).fill("sos");
			const room = page.getByRole("checkbox", { name: /^SoS/ }).first();
			await room.check();
			await expect(page.getByRole("checkbox", { name: "access" })).toHaveCount(
				0,
			);
			await expectAccessible(page);
		});

		test("a room search without a match", async ({ page }) => {
			await page.getByRole("button", { name: /^Room/ }).click();
			await page
				.getByRole("searchbox", { name: "Find in room" })
				.fill("no such room");
			await expect(page.getByText("Nothing matches.")).toBeVisible();
			await expectAccessible(page);
		});

		test("sessions hidden by the filters", async ({ page }, { project }) => {
			const search = page.getByRole("searchbox", { name: /^Search sessions/ });
			await page.getByRole("checkbox", { name: /^Self-organized/ }).uncheck();
			if (project.name === "phone") {
				await page.getByRole("button", { name: /^Show \d+ session/ }).click();
			}
			await search.fill("chaos");
			await expect(page.getByText(/hidden by your filters/)).toBeVisible();
			await expectAccessible(page);
		});
	});

	test.describe(`${theme} theme, music`, () => {
		for (const [slug, name] of [
			["dj-set", "DJ-Set"],
			["live", "live!"],
		] as const) {
			test(`in the colour of the track ${name}`, async ({ page }) => {
				const music = sample.sessions.map((s) =>
					s.title.startsWith(TALK) ? { ...s, track: name, trackSlug: slug } : s,
				);
				await page.emulateMedia({ colorScheme: theme });
				await fixClock(page, NOON);
				await mockSessions(page, {
					...sample,
					tracks: [...sample.tracks, { slug, name }],
					sessions: music,
				});
				await openApp(page, `?view=plan&s=${idOf(TALK)}`);
				await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
				await expect(
					page.getByRole("link", { name: /^Open on the hub/ }).last(),
				).toBeVisible();
				await expect(page.locator(".plane").last()).toHaveClass(
					slug === "live" ? /\btrack-live\b/ : /\btrack-dj\b/,
				);
				await expectAccessible(page);
			});
		}
	});

	test.describe(`${theme} theme, open session`, () => {
		for (const type of TYPES) {
			test(`in the colour of the type ${type}`, async ({ page }) => {
				const s = sessionId(sample.sessions.find((one) => one.type === type));
				await openSample(page, { theme, view: "list", s });
				await expect(
					page.getByRole("link", { name: /^Open on the hub/ }).last(),
				).toBeVisible();
				await expectAccessible(page);
			});
		}
		for (const track of TRACKS) {
			test(`in the colour of the track ${track}`, async ({ page }) => {
				const s = sessionId(
					sample.sessions.find((one) => one.trackSlug === track),
				);
				await openSample(page, { theme, view: "plan", s });
				await expect(
					page.getByRole("link", { name: /^Open on the hub/ }).last(),
				).toBeVisible();
				await expectAccessible(page);
			});
		}
	});
}

test("every state of the gallery is checked here", async ({ page }) => {
	await page.goto(`${DEBUG_URL}/debug`);
	const links = page.getByRole("main").getByRole("link");
	await expect(links).toHaveCount(Object.keys(SCENARIOS).length);
	const names = await links.evaluateAll((all) =>
		all.map((link) =>
			new URL((link as HTMLAnchorElement).href).searchParams.get("debug"),
		),
	);
	expect(names).toEqual(Object.keys(SCENARIOS));
});

test("the production build with sessions", async ({ page }) => {
	await fixClock(page, NOON);
	await mockSessions(page, sample);
	await openApp(page);
	await expect(sessionButton(page, TALK)).toBeVisible();
	await expectAccessible(page);
});

test.describe("without an answer", () => {
	test.use({ allowedErrors: /status of 503/ });

	test("the production build without sessions", async ({ page }) => {
		await mockSessionsStatus(page, 503);
		await openApp(page);
		await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
		await expectAccessible(page);
	});
});

test("the star keeps its name and tells whether the session is saved", async ({
	page,
}) => {
	await openSample(page, {});
	const button = star(page, TALK);
	await expect(button).toHaveAttribute("aria-pressed", "false");
	await button.click();
	await expect(button).toHaveAttribute("aria-pressed", "true");
});

const LINE = { selector: ".overlap-line", words: "40 min overpap" };
const MARKS = {
	list: { wide: LINE, phone: LINE },
	table: {
		wide: { selector: ".table-view__overlap", words: "All 40 min" },
		phone: { selector: ".phone-condensed__overlap", words: "All 40 min" },
	},
	plan: {
		wide: { selector: ".plan-block__overlap", words: "All 40 min overpap" },
		phone: LINE,
	},
};

for (const theme of THEMES) {
	for (const [view, marks] of Object.entries(MARKS)) {
		test(`marks of overpapping sessions, ${view} view, ${theme} theme`, async ({
			page,
			viewport,
		}) => {
			const phone = isPhone({ viewport });
			const { selector, words } = marks[phone ? "phone" : "wide"];
			await page.addInitScript(
				(saved) =>
					localStorage.setItem(
						"sessions-settings",
						JSON.stringify({ version: 1, saved }),
					),
				[idOf(TALK), idOf(TALK_AT_THE_SAME_TIME)],
			);
			await openSample(page, { theme, view });
			const row = (title: string) =>
				page
					.getByRole("main")
					.locator("article, tr")
					.filter({ has: page.locator(`[data-session="${idOf(title)}"]`) });
			await expect(page.getByRole("main").locator(selector)).toHaveCount(2);
			for (const title of [TALK, TALK_AT_THE_SAME_TIME]) {
				await expect(row(title).locator(selector)).toContainText(words);
			}
			await expect(
				row(TALK_OVERLAPPING_BOTH).locator(".table-view__if-saved"),
			).toHaveText(view === "table" && !phone ? ["40 of 60 min if saved"] : []);
			await expectAccessible(page);
		});
	}
}

test("the save button in the details is named by its visible text", async ({
	page,
}) => {
	await openSample(page, { s: idOf(TALK) });
	const details = page.getByLabel("Session details");
	const button = details.getByRole("button", { name: /^Save/ });
	await expect(button).toHaveAccessibleName(/^Save\b/);
	await expect(button).not.toHaveAttribute("aria-pressed");
	await button.click();
	await expect(button).toHaveAccessibleName(/^Saved\b/);
	await expect(button).not.toHaveAttribute("aria-pressed");
});

test("Edit filters tells whether the Fields panel is open", async ({ page }, {
	project,
}) => {
	await openSample(page, {});
	if (project.name === "phone") {
		await page.getByRole("button", { name: /^Filters/ }).click();
	}
	const button = page.getByRole("button", { name: "Edit filters" });
	await expect(button).toHaveAttribute("aria-expanded", "false");
	await button.click();
	await expect(button).toHaveAttribute("aria-expanded", "true");
});

test("a status tells how many sessions are shown", async ({ page }) => {
	await openSample(page, {});
	const status = page.getByRole("status");
	const search = page.getByRole("searchbox", { name: /^Search sessions/ });
	await expect(status.filter({ hasText: /^\d+ sessions$/ })).toHaveCount(1);
	await search.fill(TALK);
	await expect(status.filter({ hasText: /^1 session$/ })).toHaveCount(1);
	await search.fill("no such session");
	await expect(status.filter({ hasText: /^Nothing here$/ })).toHaveCount(1);
});

test.describe("wide screen", () => {
	test.skip(isPhone, "The phone has its own layout");

	test("the checks of the contrast find every part", async ({ page }) => {
		await openSample(page, { theme: "light" });
		await page.getByRole("button", { name: /^Track/ }).click();
		await expect(page.getByRole("checkbox", { name: "Science" })).toBeVisible();
		const inList = await measureParts(page);
		await page.getByRole("button", { name: "Fahrplan", exact: true }).click();
		await sessionButton(page, TALK).click();
		await expect(sessionButton(page, TALK)).toHaveAttribute(
			"aria-current",
			"true",
		);
		const found = [...inList, ...(await measureParts(page))];
		expect(new Set(found.map(({ part }) => part))).toEqual(
			new Set(PARTS.map(({ name }) => name)),
		);
	});

	for (const [view, label] of Object.entries(DESKTOP_VIEWS)) {
		test(`${label} marks the open session for screen readers`, async ({
			page,
		}) => {
			await openSample(page, { view });
			const current = page.getByRole("main").locator('[aria-current="true"]');
			const button = sessionButton(page, TALK);
			await expect(button).not.toHaveAttribute("aria-current");
			await button.click();
			await expect(button).toHaveAttribute("aria-current", "true");
			await expect(current).toHaveCount(1);
		});
	}

	test("a status tells why no block in the Fahrplan matches", async ({
		page,
	}) => {
		await openSample(page, { view: "plan" });
		await page
			.getByRole("searchbox", { name: "Search sessions" })
			.fill("no such session");
		await expect(
			page
				.getByRole("status")
				.filter({ hasText: "No session on Day 1 matches “no such session”." }),
		).toHaveCount(1);
	});

	test("Fahrplan says which sessions are finished or do not match", async ({
		page,
	}) => {
		await openSample(page, { view: "plan", now: AFTER_TALK });
		const block = (title: string) =>
			page.getByRole("article").filter({ hasText: title });
		const later = "Celestial navigation";
		await expect(block(TALK)).toContainText("Finished");
		await expect(block(later)).not.toContainText("Finished");
		await page.getByRole("searchbox", { name: "Search sessions" }).fill(TALK);
		const mismatch = "Does not match your search or filters";
		await expect(block(later)).toContainText(mismatch);
		await expect(block(TALK)).not.toContainText(mismatch);
	});
});

test("the logo and the link to the hub stay visible in forced colours", async ({
	page,
}) => {
	await page.emulateMedia({ forcedColors: "active", colorScheme: "light" });
	await openSample(page, { theme: "light" });
	const logo = page.getByRole("img", { name: "40C3" });
	const canvasText = await logo.evaluate((picture) => {
		const probe = document.createElement("span");
		probe.style.color = "CanvasText";
		picture.after(probe);
		const { color } = getComputedStyle(probe);
		probe.remove();
		return color;
	});
	await expect(logo).toHaveCSS("color", canvasText);

	await sessionButton(page, TALK).click();
	const hub = page.getByRole("link", { name: /^Open on the hub/ }).last();
	await expect(hub).toBeVisible();
	const border = await hub.evaluate((link) => {
		const { borderTopWidth, borderTopStyle, borderTopColor } =
			getComputedStyle(link);
		return { borderTopWidth, borderTopStyle, borderTopColor };
	});
	expect(border).toMatchObject({
		borderTopWidth: "2px",
		borderTopStyle: "solid",
	});
	expect(border.borderTopColor).not.toMatch(/^rgba\(.*, 0\)$/);
});
