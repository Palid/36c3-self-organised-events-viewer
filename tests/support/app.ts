import { test as base, expect, type Page } from "@playwright/test";

export { DEBUG_URL } from "./servers";
export { expect };

export const NOON = "2026-12-27T12:05:00+01:00";

const SESSIONS_ROUTE = "**/api/sessions";

// The browser reports this when it puts off size notifications by a frame; it is intermittent in WebKit, and nothing in the app fails.
const DELAYED_RESIZE =
	"ResizeObserver loop completed with undelivered notifications.";

export function isDelayedResize(error: Error, page: Page | null): boolean {
	if (String(error) !== DELAYED_RESIZE) return false;
	base.info().annotations.push({
		type: "browser-message",
		description: `${DELAYED_RESIZE} (${page?.url()})`,
	});
	return true;
}

interface ErrorFixtures {
	allowedErrors: RegExp;
	failOnErrors: undefined;
}

export const test = base.extend<ErrorFixtures>({
	allowedErrors: [/(?!)/, { option: true }],
	failOnErrors: [
		async ({ context, allowedErrors }, use) => {
			const errors: string[] = [];
			context.on("console", (message) => {
				if (message.type() !== "error") return;
				errors.push(`${message.text()} (${message.location().url})`);
			});
			context.on("weberror", (error) => {
				if (isDelayedResize(error.error(), error.page())) return;
				errors.push(String(error.error()));
			});
			await context.addInitScript(() => {
				document.addEventListener("securitypolicyviolation", (event) => {
					console.error(
						`Content-Security-Policy violation: ${event.violatedDirective} ${event.blockedURI}`,
					);
				});
			});
			await use(undefined);
			expect(
				errors.filter((text) => !allowedErrors.test(text)),
				"errors in the browser",
			).toEqual([]);
		},
		{ auto: true },
	],
});

export async function mockSessions(
	page: Page,
	payload: unknown,
): Promise<void> {
	await page.route(SESSIONS_ROUTE, (route) => route.fulfill({ json: payload }));
}

export async function mockSessionsStatus(
	page: Page,
	status: number,
	headers: Record<string, string> = {},
): Promise<void> {
	await page.route(SESSIONS_ROUTE, (route) =>
		route.fulfill({ status, headers }),
	);
}

export async function fixClock(page: Page, iso: string): Promise<void> {
	await page.clock.setFixedTime(iso);
}

export async function openApp(page: Page, search = ""): Promise<void> {
	await page.goto(`/${search}`);
}
