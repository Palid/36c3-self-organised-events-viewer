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

type View = "list" | "table" | "plan";

const VIEWS: View[] = ["list", "table", "plan"];
const LONGEST_TITLE_ID =
	"40c3-3519-the-deportation-project-wie-und-wohin-die-usa-weltweit-menschen-verschleppen-und-was-die-eu-sich-davon-abschauen-will";
const UNBROKEN_WORD =
	"Donaudampfschifffahrtsgesellschaftskapitänsmützenherstellerverbandsvorsitzende";
const PHONE_WIDTHS = [320, 360, 390];
const DESKTOP_WIDTHS = [1080, 1200, 1340, 1440];

interface Address {
	scenario?: string;
	view?: View;
	open?: boolean;
	query?: string;
}

async function visit(
	page: Page,
	{ scenario = "sample", view = "list", open = false, query }: Address = {},
) {
	const params = new URLSearchParams({ debug: scenario, view });
	if (open) params.set("s", LONGEST_TITLE_ID);
	if (query !== undefined) params.set("q", query);
	await page.goto(`${DEBUG_URL}/?${params}`);
	await ready(page);
}

async function ready(page: Page) {
	await expect(page.locator("#root > *").first()).toBeAttached();
	await page.evaluate(() => document.fonts.ready);
}

async function expectSessions(page: Page, view: View, phone: boolean) {
	const main = page.getByRole("main", { includeHidden: true });
	if (!phone && view === "table") {
		await expect(main.locator("tbody tr").nth(3)).toBeAttached();
	} else {
		await expect(main.locator("h3, article").nth(1)).toBeAttached();
	}
}

async function setBrowserTextSize(page: Page, size: number) {
	const session = await page.context().newCDPSession(page);
	await session.send("Page.enable");
	await session.send("Page.setFontSizes", { fontSizes: { standard: size } });
}

function sidewaysProblems(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const isHidden = (start: Element) => {
			for (let area: Element | null = start; area; area = area.parentElement) {
				if (getComputedStyle(area).clipPath === "inset(50%)") return true;
			}
			return false;
		};
		const width = document.documentElement.clientWidth;
		const problems: string[] = [];
		const describe = (element: Element) =>
			`${element.tagName.toLowerCase()}.${element.getAttribute("class") ?? ""} "${(element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40)}"`;
		const excess = document.documentElement.scrollWidth - width;
		if (excess > 0) problems.push(`the page is ${excess}px too wide`);
		const allowed = new Set<Element>();
		const own = document.querySelector('nav[aria-label="Jump to a time"]');
		if (own) allowed.add(own);
		// Only the desktop Table and Fahrplan may scroll sideways, each inside its own area.
		if (window.innerWidth >= 1080) {
			let area = document.querySelector(
				"main table, main section[aria-labelledby]",
			);
			while (area && !/auto|scroll/.test(getComputedStyle(area).overflowX)) {
				area = area.parentElement;
			}
			if (area) allowed.add(area);
		}
		const root =
			[...document.querySelectorAll("dialog[open], .phone-view-bar__menu")].at(
				-1,
			) ?? document.body;
		for (const element of [root, ...root.querySelectorAll("*")]) {
			if (!element.checkVisibility({ visibilityProperty: true })) continue;
			if (element.closest("svg") || isHidden(element)) continue;
			if (
				[...allowed].some((area) => area !== element && area.contains(element))
			) {
				continue;
			}
			const style = getComputedStyle(element);
			const hidden = element.scrollWidth - element.clientWidth;
			if (
				!allowed.has(element) &&
				/auto|scroll/.test(style.overflowX) &&
				!element.matches("input") &&
				hidden > 1
			) {
				problems.push(`${describe(element)} scrolls ${hidden}px sideways`);
			}
			const box = element.getBoundingClientRect();
			if (box.width === 0) continue;
			if (box.right > width + 1 || box.left < -1) {
				problems.push(
					`${describe(element)} spans ${Math.round(box.left)} to ${Math.round(box.right)} of ${width}`,
				);
			}
		}
		return problems.slice(0, 8);
	});
}

function unreachableControls(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const isHidden = (start: Element) => {
			for (let area: Element | null = start; area; area = area.parentElement) {
				if (getComputedStyle(area).clipPath === "inset(50%)") return true;
			}
			return false;
		};
		const root =
			[...document.querySelectorAll("dialog[open], .phone-view-bar__menu")].at(
				-1,
			) ?? document.body;
		const problems: string[] = [];
		const scrolls = (value: string) => value === "auto" || value === "scroll";
		for (const control of root.querySelectorAll<HTMLElement>(
			"button, a[href], input",
		)) {
			if (!control.checkVisibility({ visibilityProperty: true })) continue;
			if (isHidden(control)) continue;
			if (control.tabIndex < 0) continue;
			const centre = () => {
				const box = control.getBoundingClientRect();
				return [box.left + box.width / 2, box.top + box.height / 2] as const;
			};
			// scrollIntoView would also move boxes that hide their overflow, which a person cannot do.
			const bring = (share: number) => {
				for (
					let area = control.parentElement;
					area && area !== document.documentElement;
					area = area.parentElement
				) {
					const style = getComputedStyle(area);
					const frame = area.getBoundingClientRect();
					const [x, y] = centre();
					if (scrolls(style.overflowY)) {
						area.scrollTop += y - (frame.top + frame.height * share);
					}
					if (scrolls(style.overflowX)) {
						area.scrollLeft += x - (frame.left + frame.width / 2);
					}
				}
				window.scrollBy(0, centre()[1] - window.innerHeight * share);
			};
			const label = control.closest("label");
			let hit: Element | null = null;
			// A sticky heading may cover the middle of a low list while its lower part is free.
			const reached = [0.5, 0.85, 0.15].some((share) => {
				bring(share);
				hit = document.elementFromPoint(...centre());
				return hit !== null && (control.contains(hit) || label?.contains(hit));
			});
			if (reached) continue;
			const covering = hit as Element | null;
			const [x, y] = centre();
			problems.push(
				`"${control.getAttribute("aria-label") ?? (control.textContent?.trim() || label?.textContent?.trim())}" at ${Math.round(x)},${Math.round(y)} is under ${covering ? `${covering.tagName.toLowerCase()}.${covering.getAttribute("class") ?? ""}` : "nothing"}`,
			);
			if (problems.length === 8) break;
		}
		return problems;
	});
}

function textProblems(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const isHidden = (start: Element) => {
			for (let area: Element | null = start; area; area = area.parentElement) {
				if (getComputedStyle(area).clipPath === "inset(50%)") return true;
			}
			return false;
		};
		const root =
			[...document.querySelectorAll("dialog[open], .phone-view-bar__menu")].at(
				-1,
			) ?? document.body;
		const problems: string[] = [];
		const lines: {
			box: DOMRect;
			full: number;
			node: Node;
			pinned: Element | null;
			text: string;
		}[] = [];
		// A pinned bar or heading with its own background hides what scrolls under it.
		const pinnedAround = (start: Element) => {
			for (let area: Element | null = start; area; area = area.parentElement) {
				const style = getComputedStyle(area);
				if (
					style.position === "sticky" &&
					style.backgroundColor !== "rgba(0, 0, 0, 0)"
				) {
					return area;
				}
			}
			return null;
		};
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const parent = node.parentElement;
			const text = node.textContent?.trim().slice(0, 30);
			if (!parent || !text) continue;
			if (!parent.checkVisibility({ visibilityProperty: true })) continue;
			if (parent.closest("dialog:not([open])") || isHidden(parent)) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			for (const rect of range.getClientRects()) {
				let { left, right, top, bottom } = rect;
				// A line clamp or an ellipsis shortens text on purpose.
				let clamped = false;
				let shortened = false;
				// What has scrolled out of an inner list is out of sight, not cut off.
				let scrolled = false;
				for (
					let area: Element | null = parent;
					area && area !== document.body;
					area = area.parentElement
				) {
					const style = getComputedStyle(area);
					const clamps = style.webkitLineClamp !== "none";
					clamped ||= clamps;
					shortened ||= style.textOverflow === "ellipsis";
					if (style.overflowX === "visible") continue;
					const frame = area.getBoundingClientRect();
					const fixed = /hidden|clip/.test(style.overflowY);
					// The font box is taller than a tight line, hence the slack of a fifth.
					const slack = rect.height / 5;
					if (
						fixed &&
						!scrolled &&
						!clamps &&
						rect.top < Math.min(bottom, frame.bottom) &&
						(rect.bottom > frame.bottom + slack || rect.top < frame.top - slack)
					) {
						problems.push(`"${text}" is cut off at the top or bottom`);
					}
					if (
						/hidden|clip/.test(style.overflowX) &&
						!shortened &&
						!clamped &&
						rect.right > frame.right + 1
					) {
						problems.push(`"${text}" is cut off at the side`);
					}
					left = Math.max(left, frame.left);
					right = Math.min(right, frame.right);
					top = Math.max(top, frame.top);
					bottom = Math.min(bottom, frame.bottom);
					scrolled ||= /auto|scroll/.test(style.overflowY);
				}
				if (right - left > 1 && bottom - top > 1) {
					const box = new DOMRect(left, top, right - left, bottom - top);
					const pinned = pinnedAround(parent);
					lines.push({ box, full: rect.height, node, pinned, text });
				}
			}
		}
		lines.sort((a, b) => a.box.top - b.box.top);
		for (const [index, one] of lines.entries()) {
			for (const other of lines.slice(index + 1)) {
				if (other.box.top >= one.box.bottom) break;
				if (other.node === one.node || other.pinned !== one.pinned) continue;
				const across =
					Math.min(one.box.right, other.box.right) -
					Math.max(one.box.left, other.box.left);
				const down =
					Math.min(one.box.bottom, other.box.bottom) -
					Math.max(one.box.top, other.box.top);
				const height = Math.min(one.full, other.full);
				if (across > 2 && down > height / 3) {
					problems.push(`"${one.text}" overlaps "${other.text}"`);
				}
			}
		}
		return [...new Set(problems)].slice(0, 8);
	});
}

function smallTargets(page: Page, least: number): Promise<string[]> {
	return page.evaluate((min) => {
		const isHidden = (start: Element) => {
			for (let area: Element | null = start; area; area = area.parentElement) {
				if (getComputedStyle(area).clipPath === "inset(50%)") return true;
			}
			return false;
		};
		const root =
			[...document.querySelectorAll("dialog[open], .phone-view-bar__menu")].at(
				-1,
			) ?? document.body;
		const problems = new Map<string, string>();
		let measured = 0;
		for (const control of root.querySelectorAll<HTMLElement>(
			"button, a[href], input",
		)) {
			if (!control.checkVisibility({ visibilityProperty: true })) continue;
			if (control.closest("dialog:not([open])") || isHidden(control)) continue;
			let target: Element = control;
			if (control.matches('[type="checkbox"]')) {
				target = control.closest("label") ?? control;
			} else if (control.classList.contains("cover")) {
				// The button's ::after stretches it over the nearest positioned box.
				while (
					getComputedStyle(target).position === "static" &&
					target.parentElement
				) {
					target = target.parentElement;
				}
			}
			const { width, height } = target.getBoundingClientRect();
			measured += 1;
			if (width >= min - 0.5 && height >= min - 0.5) continue;
			const kind = `${control.tagName.toLowerCase()}.${control.getAttribute("class") ?? control.closest("[class]")?.getAttribute("class")}`;
			if (problems.has(kind)) continue;
			const name =
				control.getAttribute("aria-label") ??
				(control.textContent?.trim() ||
					control.closest("label")?.textContent?.trim());
			problems.set(
				kind,
				`${kind} "${name}" is ${Math.round(width * 10) / 10}x${Math.round(height * 10) / 10}`,
			);
		}
		if (measured === 0) return ["nothing was measured"];
		return [...problems.values()];
	}, least);
}

async function expectNoSideways(page: Page, where: string) {
	await expect
		.poll(() => sidewaysProblems(page), { message: where })
		.toEqual([]);
}

// Text is judged before the controls are, because reaching for those scrolls the page.
async function expectUsable(page: Page, where: string) {
	await expectNoSideways(page, where);
	await expect.poll(() => textProblems(page), { message: where }).toEqual([]);
	await expect
		.poll(() => unreachableControls(page), { message: where })
		.toEqual([]);
}

interface Screen {
	name: string;
	show: (page: Page) => Promise<void>;
}

const openFacet = (name: RegExp) => async (page: Page) => {
	const button = page.getByRole("button", { name });
	await button.click();
	await expect(button).toHaveAttribute("aria-expanded", "true");
};

const openFilters = async (page: Page) => {
	await page.getByRole("button", { name: "Filters", exact: true }).click();
	await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
};

const openSkipped = async (page: Page) => {
	await page.getByRole("button", { name: "Show which" }).click();
	await expect(page.getByRole("dialog")).toBeVisible();
};

const stateScreens: Screen[] = [
	{
		name: "offline notice",
		show: (page) => visit(page, { scenario: "offline" }),
	},
	{
		name: "missing sessions notice",
		show: (page) => visit(page, { scenario: "partial" }),
	},
	{
		name: "list of missing sessions",
		show: async (page) => {
			await visit(page, { scenario: "partial" });
			await openSkipped(page);
		},
	},
	{
		name: "first load failed",
		show: (page) => visit(page, { scenario: "failed" }),
	},
	{
		name: "nothing found",
		show: (page) => visit(page, { query: "zzzzzzzz" }),
	},
	{
		name: "day over",
		show: (page) => visit(page, { scenario: "day-over" }),
	},
];

const phoneScreens: Screen[] = [
	{ name: "List", show: (page) => visit(page) },
	{ name: "Condensed", show: (page) => visit(page, { view: "table" }) },
	{ name: "Fahrplan", show: (page) => visit(page, { view: "plan" }) },
	{ name: "session details", show: (page) => visit(page, { open: true }) },
	{
		name: "view menu",
		show: async (page) => {
			await visit(page);
			await page.getByRole("button", { name: "View", exact: true }).click();
			await expect(
				page.getByRole("button", { name: /^Condensed/ }),
			).toBeVisible();
		},
	},
	{
		name: "filters",
		show: async (page) => {
			await visit(page);
			await openFilters(page);
		},
	},
	{
		name: "filters with the room list open",
		show: async (page) => {
			await visit(page);
			await openFilters(page);
			await openFacet(/^Room/)(page);
		},
	},
	{
		name: "fields",
		show: async (page) => {
			await visit(page);
			await openFilters(page);
			await page.getByRole("button", { name: "Edit filters" }).click();
			await expect(page.getByRole("dialog", { name: "Fields" })).toBeVisible();
		},
	},
	...stateScreens,
];

const desktopScreens: Screen[] = [
	{ name: "List", show: (page) => visit(page) },
	{ name: "Table", show: (page) => visit(page, { view: "table" }) },
	{ name: "Fahrplan", show: (page) => visit(page, { view: "plan" }) },
	{ name: "List with details", show: (page) => visit(page, { open: true }) },
	{
		name: "Table with details",
		show: (page) => visit(page, { view: "table", open: true }),
	},
	{
		name: "Fahrplan with details",
		show: (page) => visit(page, { view: "plan", open: true }),
	},
	{
		name: "room list open",
		show: async (page) => {
			await visit(page);
			await openFacet(/^Room/)(page);
		},
	},
	{
		name: "fields panel",
		show: async (page) => {
			await visit(page, { view: "table" });
			await page.getByRole("button", { name: "Fields", exact: true }).click();
			await expect(page.getByRole("dialog", { name: "Fields" })).toBeVisible();
		},
	},
	...stateScreens,
];

function withUnbrokenTitles() {
	return {
		...sample,
		sessions: sample.sessions.map((session) => ({
			...session,
			title: `${UNBROKEN_WORD} ${session.title}`,
		})),
	};
}

async function visitUnbroken(page: Page, view: View, open: boolean) {
	await fixClock(page, NOON);
	await mockSessions(page, withUnbrokenTitles());
	const params = new URLSearchParams({ view });
	if (open) params.set("s", LONGEST_TITLE_ID);
	await openApp(page, `?${params}`);
	await ready(page);
}

test.describe("phone layout", () => {
	test.skip(({ hasTouch }) => !hasTouch, "needs the phone project");

	for (const width of PHONE_WIDTHS) {
		for (const view of VIEWS) {
			test(`${width}px wide, ${view} view: nothing scrolls sideways`, async ({
				page,
			}) => {
				await page.setViewportSize({ width, height: 780 });
				for (const scenario of ["sample", "parallel", "midnight"]) {
					for (const open of [false, true]) {
						await visit(page, { scenario, view, open });
						await expectSessions(page, view, true);
						await expect(
							page.getByRole("dialog", { name: "Session details" }),
						).toBeVisible({ visible: open });
						await expectNoSideways(page, `${scenario}, details ${open}`);
					}
				}
			});
		}

		test(`${width}px wide: a title with a very long word wraps`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 780 });
			for (const view of VIEWS) {
				for (const open of [false, true]) {
					await visitUnbroken(page, view, open);
					await expect(page.getByText(UNBROKEN_WORD).first()).toBeAttached();
					await expectNoSideways(page, `${view}, details ${open}`);
				}
			}
		});
	}

	for (const { name, show } of phoneScreens) {
		test(`${name}: every target is at least 44 by 44px`, async ({ page }) => {
			await show(page);
			await expect.poll(() => smallTargets(page, 44)).toEqual([]);
		});
	}

	for (const size of [
		{ width: 320, height: 568 },
		{ width: 844, height: 390 },
	]) {
		for (const { name, show } of phoneScreens.filter((screen) =>
			/details|menu|filters|fields|missing sessions$/.test(screen.name),
		)) {
			test(`${name} fits a ${size.width}x${size.height} screen`, async ({
				page,
			}) => {
				await page.setViewportSize(size);
				await show(page);
				const dialog = page.getByRole("dialog").last();
				if (name !== "view menu") {
					await expect
						.poll(async () => {
							const box = await dialog.boundingBox();
							return (
								box !== null &&
								box.x >= 0 &&
								box.y >= 0 &&
								box.x + box.width <= size.width &&
								box.y + box.height <= size.height
							);
						})
						.toBe(true);
				}
				await expectUsable(page, name);
			});
		}
	}
});

test.describe("desktop layout", () => {
	test.skip(({ hasTouch }) => hasTouch, "needs a desktop project");

	for (const width of DESKTOP_WIDTHS) {
		for (const view of VIEWS) {
			test(`${width}px wide, ${view} view: the page does not scroll sideways`, async ({
				page,
				viewport,
			}) => {
				await page.setViewportSize({ width, height: viewport?.height ?? 800 });
				for (const scenario of ["sample", "parallel", "midnight"]) {
					for (const open of [false, true]) {
						await visit(page, { scenario, view, open });
						await expectSessions(page, view, false);
						await expect(
							page.getByRole("complementary", { name: "Session details" }),
						).toBeVisible({ visible: open || view === "list" });
						await expectNoSideways(page, `${scenario}, details ${open}`);
					}
				}
			});
		}

		test(`${width}px wide: a title with a very long word stays inside`, async ({
			page,
			viewport,
		}) => {
			await page.setViewportSize({ width, height: viewport?.height ?? 800 });
			for (const view of VIEWS) {
				for (const open of [false, true]) {
					await visitUnbroken(page, view, open);
					await expect(page.getByText(UNBROKEN_WORD).first()).toBeAttached();
					await expectNoSideways(page, `${view}, details ${open}`);
				}
			}
		});
	}

	for (const view of VIEWS) {
		test(`1080px with details, ${view} view: 200px of search text stays clear of the scope`, async ({
			page,
		}) => {
			await page.setViewportSize({ width: 1080, height: 800 });
			await visit(page, { view, open: true, query: "a" });
			const search = page.getByRole("searchbox", { name: "Search sessions" });
			await expect(search).toHaveValue("a");
			const scope = page.getByTitle("Choose which fields search looks in");
			await expect
				.poll(async () => {
					const text = await search.evaluate((input) => {
						const style = getComputedStyle(input);
						const box = input.getBoundingClientRect();
						return {
							start:
								box.left +
								Number.parseFloat(style.borderLeftWidth) +
								Number.parseFloat(style.paddingLeft),
							end:
								box.right -
								Number.parseFloat(style.borderRightWidth) -
								Number.parseFloat(style.paddingRight),
						};
					});
					const button = await scope.boundingBox();
					return Math.min(text.end, button?.x ?? 0) - text.start;
				})
				.toBeGreaterThanOrEqual(200);
		});
	}

	for (const { name, show } of desktopScreens) {
		for (const width of [1080, 1440]) {
			test(`${name} at ${width}px: every target is at least 24 by 24px`, async ({
				page,
				viewport,
			}) => {
				await page.setViewportSize({ width, height: viewport?.height ?? 800 });
				await show(page);
				await expect.poll(() => smallTargets(page, 24)).toEqual([]);
			});
		}
	}
});

test.describe("zoomed desktop browser", () => {
	test.skip(({ hasTouch }) => hasTouch, "needs a desktop project");

	const zoomed = [
		{ zoom: "200% of 1280x800", width: 640, height: 400 },
		{ zoom: "400% of 1280x1024", width: 320, height: 256 },
	];
	for (const { zoom, width, height } of zoomed) {
		for (const { name, show } of phoneScreens) {
			test(`${zoom}, ${name}: content and controls stay reachable`, async ({
				page,
			}) => {
				await page.setViewportSize({ width, height });
				await show(page);
				await expectUsable(page, name);
			});
		}
	}
});

test.describe("larger browser text", () => {
	// The sizes are noted on the elements, because a larger text can change which elements there are.
	const noteTextSizes = () => {
		for (const element of document.querySelectorAll<HTMLElement>("body *")) {
			const text =
				element.matches('input[type="search"]') ||
				[...element.childNodes].some(
					(node) => node.nodeType === 3 && node.textContent?.trim(),
				);
			if (text && element.checkVisibility()) {
				element.dataset.textSize = getComputedStyle(element).fontSize;
			}
		}
	};

	const textsThatDidNotGrow = () =>
		[...document.querySelectorAll<HTMLElement>("[data-text-size]")]
			.filter((element) => {
				const before = Number.parseFloat(element.dataset.textSize ?? "");
				const after = Number.parseFloat(getComputedStyle(element).fontSize);
				// Not the full factor: some titles are capped by the screen's width.
				return after <= before + 0.5;
			})
			.map(
				(element) =>
					`${element.tagName.toLowerCase()}.${element.getAttribute("class") ?? element.parentElement?.getAttribute("class")} stays at ${element.dataset.textSize}`,
			);

	const layouts = [
		{ layout: "phone", touch: true, screens: phoneScreens },
		{ layout: "desktop", touch: false, screens: desktopScreens },
	];
	for (const { layout, touch, screens } of layouts) {
		test(`${layout}: every text follows the browser's text size`, async ({
			page,
			hasTouch,
		}) => {
			test.skip(hasTouch !== touch, "other layout");
			test.slow();
			const fixed = new Set<string>();
			for (const { show } of screens) {
				// A reload of the same entry would reopen the dialog the last screen left open.
				await page.goto("about:blank");
				await show(page);
				await page.evaluate(noteTextSizes);
				await page.evaluate(() => {
					document.documentElement.style.fontSize = "24px";
				});
				for (const text of await page.evaluate(textsThatDidNotGrow)) {
					fixed.add(text);
				}
			}
			expect([...fixed]).toEqual([]);
		});

		for (const root of [20, 24]) {
			for (const { name, show } of screens) {
				test(`${layout} ${name} with ${root}px text: nothing is cut off or overlapping`, async ({
					page,
					hasTouch,
				}) => {
					test.skip(hasTouch !== touch, "other layout");
					await setBrowserTextSize(page, root);
					await show(page);
					await expect(page.locator("html")).toHaveCSS(
						"font-size",
						`${root}px`,
					);
					await expectUsable(page, name);
				});
			}
		}
	}
});

const LOW_WINDOWS = [
	{ width: 844, height: 340 },
	{ width: 640, height: 320 },
	{ width: 320, height: 256 },
];
const WORKSHOP_ROOMS = [
	"B4/1_Workshop Space 1",
	"B4/1_Workshop Space 2",
	"B4/1_Workshop Space 2_round table",
];

const documentOverflow = (page: Page) =>
	page.evaluate(() => {
		const root = document.documentElement;
		return Math.max(
			root.scrollWidth - root.clientWidth,
			root.scrollHeight - root.clientHeight,
		);
	});

async function expectReachable(page: Page, layer: string) {
	await expect
		.poll(() => unreachableControls(page), { message: layer })
		.toEqual([]);
}

async function openAndCloseEveryLayer(page: Page) {
	const choice = page.getByRole("button", { name: /^Condensed/ });
	await page.getByRole("button", { name: "View", exact: true }).click();
	await expect(choice).toBeVisible();
	await expectReachable(page, "view menu");
	await page.keyboard.press("Escape");
	await expect(choice).toBeHidden();

	const filters = page.getByRole("dialog", { name: "Filters" });
	const show = filters.getByRole("button", { name: /^Show \d+ sessions?$/ });
	await openFilters(page);
	await expectReachable(page, "filters");
	await filters.getByRole("button", { name: "Edit filters" }).click();
	const fields = page.getByRole("dialog", { name: "Fields" });
	await expect(fields).toBeVisible();
	await expectReachable(page, "fields");
	await fields.getByRole("button", { name: "Close" }).click();
	await expect(fields).toBeHidden();
	await show.click();
	await expect(filters).toBeHidden();

	const details = page.getByRole("dialog", { name: "Session details" });
	await page.getByRole("main").locator("h3 button").first().click();
	await expect(details).toBeVisible();
	await expectReachable(page, "session details");
	await details.getByRole("button", { name: "All sessions" }).click();
	await expect(details).toBeHidden();
}

test.describe("low phone window", () => {
	test.skip(({ hasTouch }) => !hasTouch, "needs the phone project");

	for (const size of LOW_WINDOWS) {
		for (const { root, least } of [
			{ root: 16, least: 150 },
			{ root: 24, least: 100 },
		]) {
			for (const view of VIEWS) {
				test(`${size.width}x${size.height} at ${root}px, ${view} view: the bars stay, the list has room and every layer closes again`, async ({
					page,
				}) => {
					await page.setViewportSize(size);
					await setBrowserTextSize(page, root);
					await visit(page, { view });
					await expectSessions(page, view, true);
					await expect(page.locator("html")).toHaveCSS(
						"font-size",
						`${root}px`,
					);
					const bar = page.getByRole("search");
					const list = page.getByRole("main");
					await expect.poll(() => documentOverflow(page)).toBe(0);
					await expect(bar).toBeInViewport({ ratio: 1 });
					await expect
						.poll(async () => (await list.boundingBox())?.height)
						.toBeGreaterThanOrEqual(least);
					await openAndCloseEveryLayer(page);
					await expect.poll(() => documentOverflow(page)).toBe(0);
					await expect(bar).toBeInViewport({ ratio: 1 });
				});
			}
		}
	}
});

test.describe("main button of the phone filters", () => {
	test.skip(({ hasTouch }) => !hasTouch, "needs the phone project");

	const manySessions = {
		...sample,
		sessions: Array.from({ length: 40 }, (_, copy) =>
			sample.sessions.map((session) => ({
				...session,
				id: `${session.id}-${copy}`,
			})),
		).flat(),
	};

	for (const width of [320, 360]) {
		for (const root of [20, 24, 32]) {
			test(`${width}px wide with ${root}px text: "Show … sessions" is whole and 44px high`, async ({
				page,
			}) => {
				await page.setViewportSize({ width, height: 780 });
				await setBrowserTextSize(page, root);
				await fixClock(page, NOON);
				await mockSessions(page, manySessions);
				await openApp(page);
				await ready(page);
				await openFilters(page);
				const button = page.getByRole("button", {
					name: /^Show \d{4} sessions$/,
				});
				await expect(page.locator("html")).toHaveCSS("font-size", `${root}px`);
				await expect
					.poll(() =>
						button.evaluate((element) => {
							const box = element.getBoundingClientRect();
							const range = document.createRange();
							range.selectNodeContents(element);
							return {
								wider: element.scrollWidth - element.clientWidth,
								taller: element.scrollHeight - element.clientHeight,
								outside: [...range.getClientRects()].filter(
									(line) =>
										line.top < box.top - 1 ||
										line.bottom > box.bottom + 1 ||
										line.left < box.left - 1 ||
										line.right > box.right + 1,
								).length,
							};
						}),
					)
					.toEqual({ wider: 0, taller: 0, outside: 0 });
				await expect
					.poll(async () => (await button.boundingBox())?.height)
					.toBeGreaterThanOrEqual(44);
			});
		}
	}
});

// The name as far as it can be read: the large copy when it fits, else the two small lines.
const readRoomName = (heading: Element) => {
	const small = heading.querySelector("span") as HTMLElement;
	const text = small.firstChild as Text;
	const frame = small.getBoundingClientRect();
	const outer = heading.getBoundingClientRect();
	const range = document.createRange();
	let visible = "";
	let firstLine: number | undefined;
	let cut = false;
	for (let index = 0; index < text.length; index += 1) {
		range.setStart(text, index);
		range.setEnd(text, index + 1);
		const box = range.getBoundingClientRect();
		const middle = (box.left + box.right) / 2;
		const centre = (box.top + box.bottom) / 2;
		if (middle < frame.left || middle > frame.right) continue;
		if (centre < frame.top || centre > frame.bottom) continue;
		firstLine ??= box.top;
		if (
			Math.abs(box.top - firstLine) < 1 &&
			(box.top < outer.top - 1 ||
				box.bottom > outer.bottom + 1 ||
				box.right > frame.right + 1)
		) {
			cut = true;
		}
		visible += text.data[index];
	}
	return { visible: visible || heading.getAttribute("title"), cut };
};

test.describe("Fahrplan room names", () => {
	test.skip(({ hasTouch }) => hasTouch, "needs a desktop project");

	for (const root of [16, 20, 24, 32]) {
		test(`with ${root}px text, three workshop rooms read differently and no first line is cut`, async ({
			page,
		}) => {
			await setBrowserTextSize(page, root);
			await visit(page);
			await openFacet(/^Room/)(page);
			for (const room of WORKSHOP_ROOMS) {
				await page
					.getByRole("checkbox", { name: new RegExp(`^${room}\\b`) })
					.check();
			}
			await page.getByRole("button", { name: "Fahrplan", exact: true }).click();
			await expect(page.locator("html")).toHaveCSS("font-size", `${root}px`);
			const names = [];
			for (const room of WORKSHOP_ROOMS) {
				const heading = page.getByRole("heading", { name: room, exact: true });
				await expect(heading).toBeVisible();
				names.push(await heading.evaluate(readRoomName));
			}
			expect(names.filter(({ cut }) => cut)).toEqual([]);
			expect(
				new Set(names.map(({ visible }) => visible)).size,
				names.map(({ visible }) => visible).join(" | "),
			).toBe(WORKSHOP_ROOMS.length);
		});
	}
});

// What can set two states apart without the page's own colours. A border or outline that is not drawn counts for nothing.
const stateLook = (element: Element) => {
	const style = getComputedStyle(element);
	// A see-through box shows what is behind it, so only the painted colour counts.
	let area: Element | null = element;
	let background = style.backgroundColor;
	while (area?.parentElement && /, 0\)$|transparent/.test(background)) {
		area = area.parentElement;
		background = getComputedStyle(area).backgroundColor;
	}
	const line = (kind: string) =>
		style.getPropertyValue(`${kind}-style`) === "none"
			? "none"
			: ["style", "width", "color"]
					.map((part) => style.getPropertyValue(`${kind}-${part}`))
					.join(" ");
	return {
		background,
		top: line("border-top"),
		bottom: line("border-bottom"),
		outline: line("outline"),
	};
};

async function expectDifferentLooks(one: Locator, other: Locator) {
	const closed = await other.evaluate(stateLook);
	await expect.poll(() => one.evaluate(stateLook)).not.toEqual(closed);
}

test.describe("forced colours", () => {
	test.beforeEach(async ({ page }) => {
		await page.emulateMedia({ forcedColors: "active" });
	});

	test("the chosen day, the marked hour, the view and a ticked box stand out", async ({
		page,
		hasTouch,
	}) => {
		await visit(page);
		const days = page.getByRole("group", { name: "Day" }).getByRole("button");
		await expectDifferentLooks(days.nth(0), days.nth(1));
		const hours = page
			.getByRole("navigation", { name: "Jump to a time" })
			.getByRole("button");
		await expectDifferentLooks(hours.nth(0), hours.nth(1));

		if (hasTouch) {
			await page.getByRole("button", { name: "View", exact: true }).click();
			await expectDifferentLooks(
				page.getByRole("button", { name: /^List/ }),
				page.getByRole("button", { name: /^Condensed/ }),
			);
			await page.keyboard.press("Escape");
			await openFilters(page);
		} else {
			const views = page.getByRole("group", { name: "View" });
			await expectDifferentLooks(
				views.getByRole("button", { name: "List" }),
				views.getByRole("button", { name: "Table" }),
			);
		}

		const box = page.getByRole("checkbox", { name: "Show finished" });
		await expect(box).not.toBeChecked();
		const unticked = await box.evaluate(stateLook);
		await box.check();
		await page.mouse.move(0, 0);
		await expect.poll(() => box.evaluate(stateLook)).not.toEqual(unticked);
	});

	const sessions: { view: View; item: string }[] = [
		{ view: "list", item: "main article" },
		{ view: "table", item: "main tbody tr:has(button[data-session])" },
		{ view: "plan", item: "main article" },
	];
	for (const { view, item } of sessions) {
		test(`${view} view: the open session stands out`, async ({
			page,
			hasTouch,
		}) => {
			test.skip(hasTouch, "the phone's details cover the list");
			await visit(page, { view });
			const session = page.locator(item).nth(3);
			const drawn =
				view === "plan" ? session.locator(".plan-block__body") : session;
			const closed = await drawn.evaluate(stateLook);
			await session.locator("h3 button, button[data-session]").first().click();
			await expect(session.locator('[aria-current="true"]')).toBeAttached();
			await page.mouse.move(0, 0);
			await expect.poll(() => drawn.evaluate(stateLook)).not.toEqual(closed);
		});
	}
});
