import type { BrowserContextOptions, Page } from "@playwright/test";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import { DEBUG_URL, expect, fixClock, openApp, test } from "./support/app";

test.skip(({ viewport }) => viewport?.width === 1200, "same as desktop");

const DEVICES: BrowserContextOptions[] = [
	{ timezoneId: "America/Los_Angeles", locale: "en-US" },
	{ timezoneId: "America/New_York", locale: "en-US" },
	{ timezoneId: "Asia/Tokyo" },
	{ timezoneId: "Pacific/Kiritimati" },
	{ timezoneId: "Pacific/Pago_Pago" },
	{ timezoneId: "UTC" },
];

const NOTE = "All times are Hamburg time.";

const AI_HELL = "40c3-3737-notes-from-ai-hell";
const FAKE_DEVS = "40c3-3011-fake-devs";
const ENCRYPTION = "40c3-2718-end-to-end-encryption";
const BIRDGPT = "40c3-3521-birdgpt";

// Every session once more, 17 h 25 min later, so that 05:30 looks like 12:05 and the day changes among running sessions. Without a language no filter hides them.
const NIGHT_SHIFT = 1045 * 60_000;
const DAY_2 = Date.parse(String(sample.days[1]?.start));
const payload = {
	...sample,
	sessions: [
		...sample.sessions,
		...sample.sessions.map((s) => {
			const start = Date.parse(s.start) + NIGHT_SHIFT;
			return {
				...s,
				id: `${s.id}-night`,
				start: new Date(start).toISOString(),
				day: start < DAY_2 ? 1 : 2,
				languages: [],
			};
		}),
	],
};

function idOf(prefix: string, night: boolean): string {
	const found = payload.sessions.find(
		({ id }) => id.startsWith(prefix) && id.endsWith("-night") === night,
	);
	if (!found) throw new Error(`No session starts with ${prefix}`);
	return found.id;
}

const MOMENTS = [
	{
		name: "at 12:05 on Day 1",
		time: "2026-12-27T12:05:00+01:00",
		dataAt: "2026-12-27T12:00:00+01:00",
		open: idOf(AI_HELL, false),
		saved: [idOf(FAKE_DEVS, false)],
		day: "Day 1Sun 27",
		clock: "12:05",
		dataLine: "data from 12:00",
		next: { heading: "12:10", note: "in 5 min" },
		details: ["11:35 to 12:15", "10 min left", "12:30"],
	},
	{
		name: "at 05:30 in the night after Day 1",
		time: "2026-12-28T05:30:00+01:00",
		dataAt: "2026-12-28T05:25:00+01:00",
		open: idOf(AI_HELL, true),
		saved: [idOf(FAKE_DEVS, true)],
		day: "Day 1Sun 27",
		clock: "05:30",
		dataLine: "data from 05:25",
		next: { heading: "05:35", note: "in 5 min" },
		details: ["05:00 to 05:40", "10 min left", "05:55"],
	},
	{
		name: "at 06:10 on Day 2",
		time: "2026-12-28T06:10:00+01:00",
		dataAt: "2026-12-28T06:05:00+01:00",
		open: idOf(ENCRYPTION, true),
		saved: [idOf(BIRDGPT, true)],
		day: "Day 2Mon 28",
		clock: "06:10",
		dataLine: "data from 06:05",
		next: { heading: "06:25", note: "in 15 min" },
		details: ["06:50 to 07:30", "Starts in 40 min", "07:45"],
	},
];
type Moment = (typeof MOMENTS)[number];
type View = "list" | "plan";

async function show(page: Page, moment: Moment, view: View): Promise<void> {
	await fixClock(page, moment.time);
	await page.route("**/api/sessions", (route) =>
		route.fulfill({
			json: payload,
			headers: { "x-generated-at": new Date(moment.dataAt).toISOString() },
		}),
	);
	await page.addInitScript(
		(saved) =>
			localStorage.setItem(
				"sessions-settings",
				JSON.stringify({ version: 1, saved }),
			),
		moment.saved,
	);
	// The first language ticks follow this list. The locale still differs, so formats that depend on it show up.
	await page.addInitScript(() => {
		Object.defineProperties(navigator, {
			language: { value: "en-US" },
			languages: { value: ["en-US"] },
		});
	});
	await openApp(page, `?view=${view}&s=${moment.open}`);
	await expect(page.getByText("Next in this room")).toBeVisible();
}

async function showDataLine(page: Page, phone: boolean): Promise<void> {
	if (!phone) return;
	await page.keyboard.press("Escape");
	await page.getByRole("button", { name: "Filters", exact: true }).click();
}

async function dataLine(page: Page, phone: boolean): Promise<string | null> {
	await showDataLine(page, phone);
	return page.locator(".data-footer").first().textContent();
}

const readPage = (page: Page) =>
	page.evaluate(() => {
		const texts = (selector: string) =>
			[...document.querySelectorAll(selector)].map(
				({ textContent }) => textContent,
			);
		return {
			day: texts('.day-buttons [aria-pressed="true"]'),
			days: texts(".day-buttons button"),
			hours: texts('nav[aria-label="Jump to a time"] button'),
			marks: texts(".plan-grid__mark"),
			now: texts("[data-now]"),
			groups: [...document.querySelectorAll("main section[data-j]")].map(
				(group) => ({
					heading: group.querySelector("h2")?.textContent,
					note: group.querySelector("h2 + *")?.textContent,
					ids: [...group.querySelectorAll("[data-session]")].map((button) =>
						button.getAttribute("data-session"),
					),
				}),
			),
			details: texts(".details-body"),
			page: document.getElementById("root")?.textContent,
			settings: localStorage.getItem("sessions-settings"),
			address: location.search,
		};
	});

async function read(page: Page, phone: boolean) {
	return {
		...(await readPage(page)),
		dataLine: await dataLine(page, phone),
	};
}
type Shown = Awaited<ReturnType<typeof read>>;

const inBerlin = new Map<string, Shown>();

for (const moment of MOMENTS) {
	for (const view of ["list", "plan"] as const) {
		test.describe(`the ${view} ${moment.name}`, () => {
			test.skip(
				({ hasTouch }) => view === "plan" && hasTouch,
				"the grid is for desktop",
			);

			for (const device of DEVICES) {
				test.describe(() => {
					test.use(device);

					test(`is the same in ${device.timezoneId} as in Berlin`, async ({
						page,
						browser,
						baseURL,
						viewport,
						hasTouch,
					}) => {
						const key = `${view} ${moment.name}`;
						let expected = inBerlin.get(key);
						if (!expected) {
							const context = await browser.newContext({
								baseURL: String(baseURL),
								viewport,
								hasTouch,
								serviceWorkers: "block",
								timezoneId: "Europe/Berlin",
								locale: "de-DE",
							});
							const berlin = await context.newPage();
							await show(berlin, moment, view);
							expected = await read(berlin, hasTouch);
							await context.close();
							inBerlin.set(key, expected);
						}
						expect(expected.day).toEqual([moment.day]);
						expect(expected.dataLine).toContain(moment.dataLine);
						for (const text of moment.details) {
							expect(expected.details.join()).toContain(text);
						}
						expect(expected.details.join()).toContain(
							"Would overpap a saved session",
						);
						if (view === "plan") {
							expect(expected.now).toEqual([moment.clock]);
						} else {
							expect(expected.groups[0]?.heading).toBe("On now");
							expect(expected.groups[1]).toMatchObject(moment.next);
						}

						await show(page, moment, view);

						expect(
							await page.evaluate(() => new Date().getTimezoneOffset()),
						).not.toBe(-60);
						const shown = await read(page, hasTouch);
						expect({
							...shown,
							page: shown.page?.replace(NOTE, ""),
						}).toEqual(expected);
					});
				});
			}
		});
	}
}

const [first] = sample.sessions;
if (!first) throw new Error("The sample has no sessions");
const long = {
	...first,
	id: "long",
	title: "Workshop through the night",
	start: "2026-12-27T17:30:00Z",
	minutes: 30 * 60,
	day: 1,
	room: "fork",
	languages: [],
};
// 23:00 on Monday in Hamburg is Tuesday in Tokyo, and the end of the long session is still Monday in Los Angeles.
const late = {
	...long,
	id: "late",
	title: "Late on Monday",
	start: "2026-12-28T22:00:00Z",
	minutes: 40,
	day: 2,
};

for (const timezoneId of [
	"America/Los_Angeles",
	"Asia/Tokyo",
	"Europe/Berlin",
]) {
	test.describe(() => {
		test.use({ timezoneId });

		test(`a session of 30 hours has Hamburg days and times in ${timezoneId}`, async ({
			page,
			hasTouch,
		}) => {
			await fixClock(page, "2026-12-27T19:05:00+01:00");
			await page.route("**/api/sessions", (route) =>
				route.fulfill({
					json: { ...sample, sessions: [...sample.sessions, long, late] },
				}),
			);
			await page.addInitScript(() =>
				localStorage.setItem(
					"sessions-settings",
					JSON.stringify({ version: 1, saved: ["late"] }),
				),
			);
			const row = page
				.locator("main article")
				.filter({ has: page.locator('[data-session="long"]') });

			await openApp(page, "?q=through+the+night&s=long");
			const details = page.locator(".details-body");
			await expect(details).toContainText("Official talk, 1 day 6 h");
			await expect(details).toContainText("18:30 to Tue 00:30");
			await expect(details).toContainText("1 day 5 h 25 min left");
			await expect(details).toContainText("Would overpap a saved session");
			await expect(
				details.getByRole("button", { name: late.title, exact: true }),
			).toBeVisible();
			await expect(details).toContainText("Mon 23:00 to 23:40");
			await expect(row).toContainText("until Tue 00:30");

			await openApp(page, "?view=plan");
			await expect(row).toContainText(
				hasTouch ? "until Tue 00:30" : "18:30 to Tue 00:30",
			);
		});
	});
}

for (const device of DEVICES) {
	test.describe(() => {
		test.use(device);

		test(`now= in the address is Hamburg time in ${device.timezoneId}`, async ({
			page,
			hasTouch,
		}) => {
			for (const time of ["2026-12-27T12:05", "2026-12-27T03:05-08:00"]) {
				await page.goto(`${DEBUG_URL}/?debug=sample&now=${time}`);
				expect(await dataLine(page, hasTouch)).toContain("data from 12:05");
			}
		});
	});
}

for (const { timezoneId, noted } of [
	{ timezoneId: "America/New_York", noted: true },
	{ timezoneId: "Europe/Berlin", noted: false },
	{ timezoneId: "Europe/Paris", noted: false },
]) {
	test.describe(() => {
		test.use({ timezoneId });

		test(`the note about Hamburg time is ${noted ? "shown" : "absent"} in ${timezoneId}`, async ({
			page,
			hasTouch,
		}) => {
			await page.goto(`${DEBUG_URL}/?debug=sample&now=2026-12-27T12:05`);
			await showDataLine(page, hasTouch);
			await expect(page.locator(".data-footer").first()).toBeVisible();
			const note = page.getByText(NOTE, { exact: true });
			if (noted) await expect(note).toBeVisible();
			else await expect(note).toHaveCount(0);
		});
	});
}
