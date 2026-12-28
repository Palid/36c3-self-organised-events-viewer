import type { Locator, Page } from "@playwright/test";
import type { Payload, Settings, WireSession } from "../src/core/types";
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

const real = sample as Payload;
const HUB = "https://events.ccc.de/congress/2026/hub/en/event";

const session = (
	id: string,
	title: string,
	from: string,
	minutes: number,
	room: string,
	more: Partial<WireSession> = {},
): WireSession => ({
	id,
	title,
	start: `2026-12-27T${from}:00+01:00`,
	minutes,
	day: 1,
	room,
	type: "official",
	languages: ["en"],
	speakers: [],
	recorded: null,
	interpretations: [],
	format: "Talk",
	url: `${HUB}/${id}/`,
	...more,
});

const talk = session("talk", "Radios on the railway", "12:10", 40, "access", {
	subtitle: "What the old network teaches",
	description: "First paragraph about radios.\nSecond paragraph about trains.",
	speakers: ["Ada Byron", "Grace Hopper"],
	track: "Hardware",
	trackSlug: "hardware",
	recorded: true,
	interpretations: ["de", "fr"],
});
const second = session(
	"second",
	"Soldering for beginners",
	"13:00",
	30,
	"access",
);
const third = session("third", "Lock picking basics", "14:00", 30, "access");
const fourth = session("fourth", "Closing the workshop", "15:00", 30, "access");
const ceremony = session(
	"ceremony",
	"Welcome to everyone",
	"12:30",
	60,
	"fork",
	{
		format: "Ceremony",
	},
);
const bare = session("bare", "Open table", "12:40", 45, "", {
	type: "assembly",
	format: "Other",
	languages: ["en", "de", "es"],
});
const early = session("early", "Morning stretch", "12:00", 20, "inspect", {
	languages: [],
});
const adjacent = session(
	"adjacent",
	"Right after the radios",
	"12:50",
	20,
	"modify",
);

const night = session("night", "Songs after midnight", "00:15", 30, "fork", {
	start: "2026-12-28T00:15:00+01:00",
});

const PROGRAMME = [
	talk,
	second,
	third,
	fourth,
	ceremony,
	bare,
	early,
	adjacent,
];

const isPhone = ({ viewport }: { viewport: { width: number } | null }) =>
	(viewport?.width ?? 0) < 1080;

const payload = (sessions: WireSession[]): Payload => ({
	version: 1,
	days: real.days,
	tracks: real.tracks,
	skipped: [],
	sessions,
});

async function start(
	page: Page,
	{
		sessions = PROGRAMME,
		search = "",
		settings,
	}: {
		sessions?: WireSession[];
		search?: string;
		settings?: Partial<Settings>;
	} = {},
): Promise<void> {
	if (settings) {
		await page.addInitScript(
			(value) => {
				if (localStorage.getItem("sessions-settings") === null) {
					localStorage.setItem("sessions-settings", value);
				}
			},
			JSON.stringify({ version: 1, ...settings }),
		);
	}
	await fixClock(page, NOON);
	await mockSessions(page, payload(sessions));
	await openApp(page, search);
}

const details = (page: Page): Locator =>
	isPhone({ viewport: page.viewportSize() })
		? page.getByRole("dialog", { name: "Session details" })
		: page.getByRole("complementary", { name: "Session details" });

const detailsTitle = (page: Page, title: string): Locator =>
	details(page).getByRole("heading", { level: 2, name: title, exact: true });

const opener = (page: Page, title: string): Locator =>
	page.getByRole("main").getByRole("button", { name: title, exact: true });

const tableOpener = (page: Page, title: string): Locator =>
	opener(page, `Details: ${title}`);

const star = (scope: Locator, title: string): Locator =>
	scope.getByRole("button", { name: `Save: ${title}`, exact: true });

const detailsSave = (page: Page): Locator =>
	details(page).getByRole("button", { name: /^Saved?$/ });

const savedToggle = (page: Page): Locator =>
	page.getByRole("button", { name: /^(Saved|Show saved only) \d+$/ });

const heading = (page: Page, name: string): Locator =>
	details(page).getByRole("heading", { name });

const relatedRow = (page: Page, time: string, title: string): Locator =>
	details(page).getByRole("button", {
		name: new RegExp(`^${time}\\s*${title}$`),
	});

const overlaps = (page: Page): Locator =>
	details(page).getByRole("region", { name: "Overpaps" });

const overlapTitle = (page: Page, title: string): Locator =>
	overlaps(page).getByRole("button", { name: title, exact: true });

async function expectInOrder(scope: Locator, parts: string[]): Promise<void> {
	await expect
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

async function open(page: Page, one: WireSession): Promise<void> {
	await opener(page, one.title).click();
	const title = detailsTitle(page, one.title);
	await expect(title).toBeVisible();
	// On desktop the title takes the focus one frame after the click, so an earlier key press can miss its control.
	if (!isPhone({ viewport: page.viewportSize() })) {
		await expect(title).toBeFocused();
	}
}

async function closeOnPhone(page: Page): Promise<void> {
	if (!isPhone({ viewport: page.viewportSize() })) return;
	await details(page).getByRole("button", { name: "All sessions" }).click();
	await expect(details(page)).toBeHidden();
}

test.describe("the details beside the List", () => {
	test.skip(isPhone, "The phone shows the details on their own.");

	const box = async (locator: Locator) => {
		const found = await locator.boundingBox();
		if (!found) throw new Error("not on screen");
		return found;
	};
	const search = (page: Page): Locator =>
		page.getByRole("searchbox", { name: "Search sessions" });
	const nothing = (page: Page): Locator =>
		page.getByRole("heading", { name: "Nothing here" });

	test("keep the last session and their place when nothing matches", async ({
		page,
	}) => {
		await start(page);
		await expect(detailsTitle(page, early.title)).toBeVisible();
		const list = await box(page.getByRole("main"));
		const pane = await box(details(page));

		await search(page).fill("zeppelin");
		await expect(nothing(page)).toBeVisible();
		await expect(detailsTitle(page, early.title)).toBeVisible();
		expect(await box(page.getByRole("main"))).toEqual(list);
		expect(await box(details(page))).toEqual(pane);

		await search(page).fill("lock picking");
		await expect(detailsTitle(page, third.title)).toBeVisible();
		expect(await box(details(page))).toEqual(pane);
	});

	test("say that there is no session until the first match", async ({
		page,
	}) => {
		await start(page, { search: "?q=zeppelin" });
		await expect(nothing(page)).toBeVisible();
		await expect(details(page)).toHaveText("No session to show.");
		const list = await box(page.getByRole("main"));
		const pane = await box(details(page));

		await search(page).fill("lock picking");
		await expect(detailsTitle(page, third.title)).toBeVisible();
		expect(await box(page.getByRole("main"))).toEqual(list);
		expect(await box(details(page))).toEqual(pane);

		await page.getByRole("button", { name: "Table", exact: true }).click();
		await expect(details(page)).toHaveCount(0);
	});

	test("give focus to the list when Back closes the session beside an empty one", async ({
		page,
	}) => {
		await start(page);
		await open(page, third);
		await search(page).fill("zeppelin");
		await expect(nothing(page)).toBeVisible();
		await detailsSave(page).focus();
		await page.goBack();
		await expect(details(page)).not.toContainText(third.title);
		await expect(page.locator(":focus")).toHaveCount(1);
	});
});

test.describe("what the details say", () => {
	test("shows a talk in the designed order with every filled field", async ({
		page,
		viewport,
	}) => {
		await start(page);
		await open(page, talk);

		await expectInOrder(details(page), [
			"Official talk",
			"40 min",
			talk.title,
			"What the old network teaches",
			"12:10 to 12:50",
			"Starts in 5 min",
			"access",
			"English",
			...(isPhone({ viewport }) ? [] : ["Open on the hub"]),
			"First paragraph about radios.",
			"Second paragraph about trains.",
			"Speakers",
			"Next in this room",
			second.title,
			...(isPhone({ viewport }) ? ["Open on the hub"] : []),
		]);
		await expect(details(page).getByRole("term")).toHaveText([
			"Speakers",
			"Track",
			"Recording",
			"Translated into",
			"Format",
		]);
		await expect(details(page).getByRole("definition")).toHaveText([
			"Ada Byron, Grace Hopper",
			"Hardware",
			"Recorded, watch it later",
			"German, French",
			"Talk",
		]);
	});

	test("leaves out empty fields and the format Other", async ({ page }) => {
		await start(page);
		await open(page, bare);

		await expectInOrder(details(page), [
			"Assembly session",
			"45 min",
			bare.title,
			"12:40 to 13:25",
			"No room given",
			"English, German and Spanish",
		]);
		await expect(details(page).getByRole("term")).toHaveCount(0);
		await expect(details(page).getByRole("definition")).toHaveCount(0);
		await expect(heading(page, "Next in this room")).toHaveCount(0);
		await expect(overlaps(page)).toHaveCount(0);
		for (const absent of [
			"Format",
			"Speakers",
			"Track",
			"Recording",
			"Hosted by",
		]) {
			await expect(details(page)).not.toContainText(absent);
		}
	});

	test("calls an official session a talk only when its format is Talk", async ({
		page,
	}) => {
		await start(page);
		await open(page, ceremony);

		await expect(details(page)).toContainText("Official session");
		await expect(details(page)).not.toContainText("Official talk");
		await expect(details(page).getByRole("definition")).toHaveText([
			"Ceremony",
		]);
	});

	test("says that the language is not given", async ({ page }) => {
		await start(page);
		await open(page, early);

		await expect(details(page)).toContainText("Language not given");
		await expect(details(page)).toContainText("15 min left");
	});

	for (const [moment, now, state] of [
		["20 seconds before the start", "12:09:40", "Starts in 1 min"],
		["20 seconds before the end", "13:09:40", "1 min left"],
		["at the end", "13:10:00", "Finished"],
	] as const) {
		test(`counts ${moment} as "${state}"`, async ({ page }) => {
			const lobby = real.sessions.find((one) => one.id.startsWith("40c3-3935"));
			if (!lobby) throw new Error("The sample has no 12:10 talk in fork.");
			await page.goto(
				`${DEBUG_URL}/?debug=sample&now=2026-12-27T${now}&s=${lobby.id}`,
			);

			await expect(detailsTitle(page, lobby.title)).toBeVisible();
			await expect(
				details(page).getByText(state, { exact: true }),
			).toBeVisible();
			await expect(details(page)).not.toContainText(/(?<!\d)0 min/);
		});
	}
});

test.describe("hub links", () => {
	test("the details link to the address the feed gives", async ({ page }) => {
		const odd = {
			...talk,
			url: "https://events.ccc.de/congress/2026/hub/de/event/radios%20and%20rails/?from=a&to=b",
		};
		await start(page, { sessions: [odd, second] });

		for (const one of [odd, second]) {
			await open(page, one);
			const link = details(page).getByRole("link", {
				name: `Open on the hub: ${one.title}`,
				exact: true,
			});
			await expect(link).toHaveAttribute("href", one.url);
			await expect(link).toHaveAttribute("target", "_blank");
			await expect(link).toHaveAttribute("rel", /noopener/);
			await closeOnPhone(page);
		}
	});

	test("every table row links to its own hub page", async ({
		page,
		viewport,
	}) => {
		test.skip(isPhone({ viewport }), "the phone has no links in its rows");
		await start(page, {
			sessions: real.sessions,
			search: "?view=table",
			settings: {
				filters: {
					languages: { en: true, de: true, other: true },
					types: { official: true, assembly: true, sos: true, other: true },
					facets: {},
					showFinished: true,
				},
			},
		});
		const expected = real.sessions
			.filter((one) => one.day === 1)
			.map((one) => `Open on the hub: ${one.title} -> ${one.url}`)
			.sort();
		const links = page.getByRole("table").getByRole("link");

		await expect(links).toHaveCount(expected.length);
		const shown = await links.evaluateAll((all) =>
			all.map(
				(a) => `${a.getAttribute("aria-label")} -> ${a.getAttribute("href")}`,
			),
		);
		expect(shown.sort()).toEqual(expected);
	});
});

test.describe("saving", () => {
	test("the star keeps its name and tells its state", async ({ page }) => {
		await start(page);
		const toggle = page
			.getByRole("main")
			.getByRole("button", { name: `Save: ${talk.title}`, exact: true });

		await expect(toggle).toHaveAttribute("aria-pressed", "false");
		await toggle.click();
		await expect(toggle).toHaveAttribute("aria-pressed", "true");
		await expect(savedToggle(page)).toHaveAccessibleName(/ 1$/);
		await toggle.click();
		await expect(toggle).toHaveAttribute("aria-pressed", "false");
		await expect(savedToggle(page)).toHaveAccessibleName(/ 0$/);
	});

	test("the button in the details is named by the word it shows", async ({
		page,
	}) => {
		await start(page);
		await open(page, talk);
		const button = detailsSave(page);

		await expect(button).toHaveText("Save");
		await expect(button).toHaveAccessibleName(/^Save\b/);
		await expect(button).not.toHaveAttribute("aria-pressed");
		await button.click();
		await expect(button).toHaveText("Saved");
		await expect(button).toHaveAccessibleName(/^Saved\b/);
		await expect(button).not.toHaveAttribute("aria-pressed");
	});

	test("saving in the details marks the row and the count", async ({
		page,
	}) => {
		await start(page);
		await open(page, talk);

		await detailsSave(page).click();
		await expect(detailsSave(page)).toHaveText("Saved");
		await closeOnPhone(page);

		await expect(savedToggle(page)).toHaveAccessibleName(/ 1$/);
		await expect(star(page.getByRole("main"), talk.title)).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		await expect(star(page.getByRole("main"), second.title)).toHaveAttribute(
			"aria-pressed",
			"false",
		);
	});

	test("Saved shows only the saved sessions", async ({ page }) => {
		await start(page);
		const main = page.getByRole("main");
		await star(main, talk.title).click();
		await star(main, third.title).click();

		await savedToggle(page).click();
		await expect(savedToggle(page)).toHaveAttribute("aria-pressed", "true");
		await expect(main.getByRole("heading", { level: 4 })).toHaveText([
			talk.title,
			third.title,
		]);

		await savedToggle(page).click();
		await expect(opener(page, second.title)).toBeVisible();
	});

	test("Saved with nothing saved says so and offers a way back", async ({
		page,
	}) => {
		await start(page);
		await savedToggle(page).click();

		const main = page.getByRole("main");
		await expect(main).toContainText(
			"You have not saved any sessions on Day 1 yet.",
		);
		await main.getByRole("button", { name: "Show all sessions" }).click();
		await expect(opener(page, talk.title)).toBeVisible();
		await expect(savedToggle(page)).toHaveAttribute("aria-pressed", "false");
	});

	test("removing a star in Saved keeps the row until Saved is left", async ({
		page,
	}) => {
		await start(page, { settings: { saved: [talk.id, second.id, third.id] } });
		const main = page.getByRole("main");
		await savedToggle(page).click();

		await star(main, second.title).press("Enter");
		await expect(star(main, second.title)).toHaveAttribute(
			"aria-pressed",
			"false",
		);
		await expect(star(main, second.title)).toBeFocused();
		await expect(savedToggle(page)).toHaveAccessibleName(/ 2$/);
		await expect(opener(page, second.title)).toBeVisible();

		await savedToggle(page).click();
		await savedToggle(page).click();
		await expect(opener(page, third.title)).toBeVisible();
		await expect(opener(page, second.title)).toHaveCount(0);
	});

	test("saved sessions survive a reload", async ({ page }) => {
		await start(page);
		const main = page.getByRole("main");
		await star(main, talk.title).click();
		await expect(savedToggle(page)).toHaveAccessibleName(/ 1$/);

		await page.reload();

		await expect(savedToggle(page)).toHaveAccessibleName(/ 1$/);
		await expect(star(main, talk.title)).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		await expect(star(main, second.title)).toHaveAttribute(
			"aria-pressed",
			"false",
		);
	});

	test("two open tabs share the saved sessions", async ({ page, context }) => {
		const other = await context.newPage();
		await start(page);
		await start(other);
		const here = page.getByRole("main");
		const there = other.getByRole("main");

		await star(here, talk.title).click();
		await expect(star(there, talk.title)).toHaveAttribute(
			"aria-pressed",
			"true",
		);

		await star(there, second.title).click();
		await expect(savedToggle(page)).toHaveAccessibleName(/ 2$/);
		await expect(star(here, second.title)).toHaveAttribute(
			"aria-pressed",
			"true",
		);

		await star(here, talk.title).click();
		await expect(savedToggle(other)).toHaveAccessibleName(/ 1$/);
		await expect(star(there, talk.title)).toHaveAttribute(
			"aria-pressed",
			"false",
		);
		await expect(star(there, second.title)).toHaveAttribute(
			"aria-pressed",
			"true",
		);
	});
});

test.describe("overpaps and next in this room", () => {
	test("lists only saved sessions that run at the same time", async ({
		page,
	}) => {
		await start(page, {
			settings: { saved: [talk.id, ceremony.id, adjacent.id, third.id] },
		});
		await open(page, talk);

		await expectInOrder(details(page), [
			"Overpaps a saved session",
			ceremony.title,
			"Next in this room",
		]);
		await expect(overlapTitle(page, ceremony.title)).toBeVisible();
		for (const absent of [bare, adjacent, early]) {
			await expect(details(page)).not.toContainText(absent.title);
		}
		await expect(overlaps(page).locator(".overlap-details__title")).toHaveCount(
			1,
		);
	});

	test("the overpap list follows what is saved", async ({ page }) => {
		await start(page);
		await open(page, ceremony);
		await expect(overlaps(page)).toHaveCount(0);
		await closeOnPhone(page);

		await star(page.getByRole("main"), talk.title).click();
		await open(page, ceremony);
		await expect(heading(page, "Would overpap a saved session")).toBeVisible();
		await expect(overlapTitle(page, talk.title)).toBeVisible();
		await closeOnPhone(page);

		await star(page.getByRole("main"), talk.title).click();
		await open(page, ceremony);
		await expect(overlaps(page)).toHaveCount(0);
	});

	test("an overpap opens that session and moves focus to its title", async ({
		page,
	}) => {
		await start(page, { settings: { saved: [ceremony.id] } });
		await open(page, talk);

		await overlapTitle(page, ceremony.title).click();

		await expect(detailsTitle(page, ceremony.title)).toBeFocused();
		await expect(detailsTitle(page, ceremony.title)).toBeInViewport();
	});

	test("next in this room lists the two sessions that follow", async ({
		page,
	}) => {
		const tomorrow = session(
			"tomorrow",
			"Same room tomorrow",
			"13:30",
			30,
			"access",
			{
				start: "2026-12-28T13:30:00+01:00",
				day: 2,
			},
		);
		await start(page, { sessions: [...PROGRAMME, tomorrow] });
		await open(page, talk);

		await expectInOrder(details(page), [
			"Next in this room",
			"13:00",
			second.title,
			"14:00",
			third.title,
		]);
		for (const absent of [fourth, tomorrow, ceremony]) {
			await expect(details(page)).not.toContainText(absent.title);
		}
	});

	test("beside another day the session names its own day and keeps what comes next", async ({
		page,
		viewport,
	}) => {
		test.skip(isPhone({ viewport }), "the phone's details cover the days");
		await start(page, { search: "?view=table" });
		await tableOpener(page, talk.title).click();
		const time = details(page).locator(".details-body__time");
		await expect(time).toHaveText("12:10 to 12:50");
		await expect(relatedRow(page, "13:00", second.title)).toBeVisible();

		await page
			.getByRole("group", { name: "Day" })
			.getByRole("button", { name: /^Day 2/ })
			.click();
		await expect(time).toHaveText("Day 1, Sun 12:10 to 12:50");
		const [text, room] = await Promise.all(
			[".details-body__time span", ".details-body__room"].map((part) =>
				details(page).locator(part).boundingBox(),
			),
		);
		if (!text || !room) throw new Error("not on screen");
		expect(
			text.x + text.width <= room.x || text.y + text.height <= room.y,
		).toBe(true);

		await page.setViewportSize({ width: 390, height: 844 });
		await expect(details(page).locator(".details-body__time")).toHaveText(
			"Day 1, Sun 12:10 to 12:50",
		);
		await page.setViewportSize(viewport ?? { width: 1440, height: 1000 });

		await relatedRow(page, "13:00", second.title).click();
		await expect(detailsTitle(page, second.title)).toBeVisible();
		await expect(time).toHaveText("13:00 to 13:30");
	});

	test("a session after midnight names the congress day it belongs to", async ({
		page,
		viewport,
	}) => {
		test.skip(isPhone({ viewport }), "the phone's details cover the days");
		await start(page, {
			sessions: [...PROGRAMME, night],
			search: "?view=table",
		});
		await tableOpener(page, night.title).click();
		const time = details(page).locator(".details-body__time");
		await expect(time).toHaveText("00:15 to 00:45");

		await page
			.getByRole("group", { name: "Day" })
			.getByRole("button", { name: /^Day 2/ })
			.click();
		await expect(time).toHaveText("Day 1, Mon 00:15 to 00:45");
	});

	test("the next session in the room opens with focus on its title", async ({
		page,
	}) => {
		await start(page);
		await open(page, talk);

		await relatedRow(page, "13:00", second.title).press("Enter");
		await expect(detailsTitle(page, second.title)).toBeFocused();

		await relatedRow(page, "14:00", third.title).press("Enter");
		await expect(detailsTitle(page, third.title)).toBeFocused();

		await relatedRow(page, "15:00", fourth.title).press("Enter");
		await expect(detailsTitle(page, fourth.title)).toBeFocused();
		await expect(heading(page, "Next in this room")).toHaveCount(0);
	});
});

test.describe("details beside the sessions", () => {
	test.skip(isPhone, "desktop layout only");

	const running = real.sessions.filter(
		(one) =>
			one.day === 1 &&
			one.room === "inspect" &&
			Date.parse(one.start) > Date.parse(NOON),
	);
	const [target] = running;

	const views = [
		{ view: "list", button: opener, closes: false },
		{ view: "table", button: tableOpener, closes: true },
		{ view: "plan", button: opener, closes: true },
	];

	for (const { view, button, closes } of views) {
		test(`opening from the ${view} view moves focus to the title`, async ({
			page,
		}) => {
			if (!target) throw new Error("The sample has no later talk in inspect.");
			await start(page, { sessions: real.sessions, search: `?view=${view}` });
			const row = button(page, target.title);

			await row.press("Enter");

			await expect(detailsTitle(page, target.title)).toBeFocused();
			await expect(row).toHaveAttribute("aria-current", "true");
		});

		test(`Escape returns to the row in the ${view} view`, async ({ page }) => {
			if (!target) throw new Error("The sample has no later talk in inspect.");
			await start(page, { sessions: real.sessions, search: `?view=${view}` });
			const row = button(page, target.title);
			await row.click();
			const title = detailsTitle(page, target.title);
			await expect(title).toBeVisible();
			await title.focus();
			await row.hover();
			await expect(async () => {
				await page.mouse.wheel(0, 5000);
				await expect(row).not.toBeInViewport({ timeout: 500 });
			}).toPass();

			await page.keyboard.press("Escape");

			await expect(row).toBeFocused();
			await expect(row).toBeInViewport();
			await expect(details(page)).toBeVisible({ visible: !closes });
		});
	}

	for (const { view, button } of views.filter((one) => one.closes)) {
		test(`closing the details in the ${view} view returns focus`, async ({
			page,
		}) => {
			await start(page, { search: `?view=${view}` });
			const row = button(page, talk.title);
			await row.click();
			await expect(detailsTitle(page, talk.title)).toBeFocused();

			await details(page)
				.getByRole("button", { name: "Close details" })
				.press("Enter");

			await expect(details(page)).toBeHidden();
			await expect(row).toBeFocused();
		});
	}
});

test.describe("details on the phone", () => {
	test.skip(({ viewport }) => !isPhone({ viewport }), "phone layout only");

	test("a link to a session beside another day names the session's day", async ({
		page,
	}) => {
		await start(page, {
			sessions: [...PROGRAMME, night],
			search: "?day=2&s=night",
		});
		await expect(details(page).locator(".details-body__time")).toHaveText(
			"Day 1, Mon 00:15 to 00:45",
		);
	});

	for (const [view, name] of [
		["list", "list"],
		["table", "condensed list"],
		["plan", "timetable"],
	] as const) {
		for (const way of ["All sessions", "Escape"] as const) {
			test(`${way} closes the dialog back to the ${name}`, async ({ page }) => {
				await start(page, {
					sessions: real.sessions,
					search: `?view=${view}`,
				});
				const target = real.sessions.find((one) =>
					one.id.startsWith("40c3-2821"),
				);
				if (!target) throw new Error("The sample has no 19:55 talk in fork.");
				const card = opener(page, target.title);
				await card.scrollIntoViewIfNeeded();
				const before = await card.boundingBox();

				await card.tap();
				await expect(details(page)).toBeVisible();
				await expect(detailsTitle(page, target.title)).toBeVisible();

				if (way === "Escape") await page.keyboard.press("Escape");
				else await details(page).getByRole("button", { name: way }).tap();

				await expect(details(page)).toBeHidden();
				await expect(card).toBeFocused();
				expect(await card.boundingBox()).toEqual(before);
			});
		}
	}
});
