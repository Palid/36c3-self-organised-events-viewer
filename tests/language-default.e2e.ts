import type { Locator, Page } from "@playwright/test";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import { expect, fixClock, mockSessions, NOON, test } from "./support/app";

const SETTINGS_KEY = "sessions-settings";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1080;
const toCome = sample.sessions.filter(
	(s) =>
		s.day === 1 && Date.parse(s.start) + s.minutes * 60_000 > Date.parse(NOON),
);
const ALL = toCome.length;
const WITHOUT_GERMAN = toCome.filter(
	(s) => !s.languages.length || s.languages.some((code) => code !== "de"),
).length;

const controls = (page: Page): Locator =>
	isPhone(page)
		? page.getByRole("dialog", { name: "Filters", exact: true })
		: page.getByRole("complementary", { name: "Day and filters" });
const language = (page: Page, name: string): Locator =>
	controls(page)
		.getByRole("group", { name: "Language" })
		.getByRole("checkbox", { name: new RegExp(`^${name}`) });
const reset = (page: Page): Locator =>
	controls(page).getByRole("button", { name: /^Reset/ });

async function serve(page: Page, payload: unknown = sample): Promise<void> {
	await fixClock(page, NOON);
	await mockSessions(page, payload);
}

async function showFilters(page: Page): Promise<void> {
	if (isPhone(page)) {
		await page.getByRole("button", { name: "Filters", exact: true }).click();
	}
	await expect(language(page, "English")).toBeVisible();
}

async function visit(page: Page): Promise<void> {
	await page.goto("/?view=table");
	await showFilters(page);
}

async function expectLanguages(
	page: Page,
	ticks: { en?: boolean; de: boolean; other?: boolean },
): Promise<void> {
	const { en = true, de, other = true } = ticks;
	await expect(language(page, "English")).toBeChecked({ checked: en });
	await expect(language(page, "German")).toBeChecked({ checked: de });
	await expect(language(page, "Other / unspecified")).toBeChecked({
		checked: other,
	});
}

// The phone counts on the sheet's main button, the desktop in its status text.
async function expectCount(page: Page, count: number): Promise<void> {
	if (isPhone(page)) {
		await expect(
			controls(page).getByRole("button", {
				name: `Show ${count} sessions`,
				exact: true,
			}),
		).toBeVisible();
	} else {
		await expect(page.locator(".result-status")).toHaveText(
			`${count} sessions`,
		);
	}
}

const settings = (page: Page) =>
	page.evaluate(
		(key) => JSON.parse(localStorage.getItem(key) ?? "null"),
		SETTINGS_KEY,
	);

test("the sample has sessions held only in German", () => {
	expect(WITHOUT_GERMAN).toBeGreaterThan(0);
	expect(ALL).toBeGreaterThan(WITHOUT_GERMAN);
});

for (const { locale, german } of [
	{ locale: "de-DE", german: true },
	{ locale: "de-AT", german: true },
	{ locale: "en-US", german: false },
	{ locale: "fr-FR", german: false },
]) {
	test.describe(`a first visit with the browser set to ${locale}`, () => {
		test.use({ locale });

		test(`has German ${german ? "ticked" : "unticked"}`, async ({ page }) => {
			await serve(page);
			await visit(page);

			await expectLanguages(page, { de: german });
			await expectCount(page, german ? ALL : WITHOUT_GERMAN);
			await expect(reset(page)).toHaveCount(0);

			await language(page, "German").click();
			await expectLanguages(page, { de: !german });
			await expectCount(page, german ? WITHOUT_GERMAN : ALL);

			await reset(page).click();
			await expectLanguages(page, { de: german });
			await expectCount(page, german ? ALL : WITHOUT_GERMAN);
		});
	});
}

test("a browser that lists German second starts with German ticked", async ({
	page,
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "languages", {
			get: () => ["en-US", "de-CH", "fr"],
		});
	});
	await serve(page);
	await visit(page);

	expect(await page.evaluate(() => navigator.language)).toBe("en-US");
	await expectLanguages(page, { de: true });
	await expectCount(page, ALL);
});

test.describe("a chosen language", () => {
	test.use({ locale: "de-DE" });

	test("survives a reload and holds in a new tab", async ({
		page,
		context,
	}) => {
		await serve(page);
		await visit(page);
		await language(page, "German").uncheck();
		await expectCount(page, WITHOUT_GERMAN);

		if (isPhone(page)) {
			await controls(page)
				.getByRole("button", { name: /^Show \d+ sessions$/ })
				.click();
			await expect(controls(page)).toBeHidden();
			await expect
				.poll(() => page.evaluate(() => history.state?.sessions ?? null))
				.toBeNull();
		}
		await page.reload();
		await showFilters(page);
		await expectLanguages(page, { de: false });
		await expectCount(page, WITHOUT_GERMAN);

		const other = await context.newPage();
		await serve(other);
		await visit(other);
		await expectLanguages(other, { de: false });
		await expectCount(other, WITHOUT_GERMAN);
	});

	test("reaches a tab that is already open, which then keeps it", async ({
		page,
		context,
	}) => {
		const other = await context.newPage();
		await serve(page);
		await serve(other);
		await visit(page);
		await visit(other);
		await expectLanguages(other, { de: true });

		await language(page, "German").uncheck();
		await expectLanguages(other, { de: false });

		await controls(other)
			.getByRole("checkbox", { name: /^Show finished/ })
			.check();
		await other.reload();
		await expect
			.poll(async () => (await settings(other)).filters)
			.toMatchObject({
				languages: { en: true, de: false, other: true },
				showFinished: true,
			});
	});
});

test.describe("when the browser's language changes between visits", () => {
	for (const chosen of [false, true]) {
		test(
			chosen
				? "a chosen language stays"
				: "untouched languages follow the browser",
			async ({ page }) => {
				await page.addInitScript(() => {
					const codes = localStorage.getItem("test-languages");
					if (codes === null) return;
					Object.defineProperty(navigator, "languages", {
						get: () => codes.split(","),
					});
				});
				await serve(page);
				await visit(page);
				await expectLanguages(page, { de: false });
				if (chosen) {
					await language(page, "German").check();
					await language(page, "German").uncheck();
				}

				await page.evaluate(() =>
					localStorage.setItem("test-languages", "de-DE,en"),
				);
				await page.goto("/?view=list");
				await showFilters(page);
				await expectLanguages(page, { de: !chosen });

				await page.evaluate(() =>
					localStorage.setItem("test-languages", "fr-FR,en"),
				);
				await page.goto("/?view=table");
				await showFilters(page);
				await expectLanguages(page, { de: false });
			},
		);
	}
});

test("the label fits on one line next to a count of three digits", async ({
	page,
}) => {
	const [first] = sample.sessions;
	const many = Array.from({ length: 388 }, (_, index) => ({
		...first,
		id: `unspecified-${index}`,
		start: "2026-12-27T14:00:00+01:00",
		day: 1,
		languages: [],
	}));
	const widths = isPhone(page)
		? [320, 360, 390]
		: [1080, 1152, 1200, 1280, 1340, 1440, 1920];
	await serve(page, { ...sample, sessions: [...sample.sessions, ...many] });
	await visit(page);
	const height = page.viewportSize()?.height ?? 0;
	const row = controls(page)
		.getByRole("group", { name: "Language" })
		.locator("label", { hasText: "Other / unspecified" });
	await expect(language(page, "Other / unspecified")).toHaveAccessibleName(
		/^Other \/ unspecified\s*\d{3}$/,
	);

	const counts = controls(page).locator(".filters__count");

	for (const width of widths) {
		await page.setViewportSize({ width, height });
		await page.evaluate(() => document.fonts.ready);
		const measured = await row.evaluate((element) => {
			const boxes = [...element.querySelectorAll("span")].map((span) => {
				const range = document.createRange();
				range.selectNodeContents(span);
				return range;
			});
			const [name, count] = boxes;
			if (!name || !count) throw new Error("The row has no name and count");
			return {
				lines: name.getClientRects().length,
				gap:
					count.getBoundingClientRect().left -
					name.getBoundingClientRect().right,
				rest:
					element.getBoundingClientRect().right -
					count.getBoundingClientRect().right,
			};
		});
		const ends = await counts.evaluateAll((elements) =>
			elements.map((element) => {
				const range = document.createRange();
				range.selectNodeContents(element);
				return Math.round(range.getBoundingClientRect().right * 10) / 10;
			}),
		);
		expect(ends.length).toBeGreaterThan(6);
		expect(new Set(ends).size, `right edges at ${width}px`).toBe(1);
		expect(measured.lines, `lines at ${width}px`).toBe(1);
		expect(measured.gap, `gap at ${width}px`).toBeGreaterThanOrEqual(3.5);
		expect(
			measured.rest,
			`room after the count at ${width}px`,
		).toBeGreaterThanOrEqual(0);
	}
});
