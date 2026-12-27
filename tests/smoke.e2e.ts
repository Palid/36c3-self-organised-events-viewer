import AxeBuilder from "@axe-core/playwright";
import {
	DEBUG_URL,
	expect,
	fixClock,
	mockSessions,
	NOON,
	openApp,
	test,
} from "./support/app";

test.beforeEach(async ({ page }) => {
	await fixClock(page, NOON);
	await mockSessions(page, {});
});

test("the production build starts without accessibility violations", async ({
	page,
}) => {
	await openApp(page);
	await expect(page).toHaveTitle(/40C3 sessions/i);
	await expect(page.locator("#root > *").first()).toBeAttached();
	const { violations } = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa"])
		.analyze();
	expect(violations).toEqual([]);
});

test("the debug build starts", async ({ page }) => {
	await page.goto(DEBUG_URL);
	await expect(page).toHaveTitle(/40C3 sessions/i);
	await expect(page.locator("#root > *").first()).toBeAttached();
});
