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

interface Entry {
	title: string;
	time: string;
	minutes: number;
	type: "official" | "assembly" | "sos" | "other";
	languages: string[];
	room: string;
	day?: number;
	description?: string;
	speakers?: string[];
	track?: string;
	recorded?: boolean | null;
	format?: string;
	host?: string;
	interpretations?: string[];
}

const session = ({ time, day = 1, ...entry }: Entry) => ({
	id: entry.title,
	day,
	start: `2026-12-${26 + day}T${time}:00+01:00`,
	speakers: [],
	recorded: true,
	format: "Talk",
	interpretations: [],
	url: "https://events.ccc.de/",
	...entry,
});

// At 12:05 on Day 1 the first session is over, the second is running and the German one is filtered out.
const schedule = {
	...sample,
	sessions: [
		session({
			title: "Opening Ceremony",
			time: "11:00",
			minutes: 30,
			type: "official",
			languages: ["en"],
			room: "access",
		}),
		session({
			title: "Lockpicking basics",
			time: "12:00",
			minutes: 60,
			type: "assembly",
			languages: ["en"],
			room: "Hexenhaus",
			description: "Bring your own padlocks",
			format: "Workshop",
		}),
		session({
			title: "Firmware archaeology",
			time: "12:30",
			minutes: 45,
			type: "official",
			languages: ["en"],
			room: "distribute",
			description: "Dumping an old badge",
			speakers: ["Ada Tinker"],
			track: "Hardware",
			recorded: false,
		}),
		session({
			title: "Löten für Anfänger",
			time: "13:00",
			minutes: 120,
			type: "sos",
			languages: ["de"],
			room: "SoS Shanghai",
			description: "Solder your first badge",
		}),
		session({
			title: "Quiet hour",
			time: "14:00",
			minutes: 150,
			type: "other",
			languages: [],
			room: "Chill Room",
			recorded: null,
		}),
		session({
			title: "Mesh networks",
			time: "15:30",
			minutes: 40,
			type: "official",
			languages: ["en", "de"],
			room: "inspect",
			speakers: ["Grace Relay"],
			track: "Science",
			host: "c-base",
		}),
		session({
			title: "Badge soldering",
			time: "16:00",
			minutes: 30,
			type: "assembly",
			languages: ["en"],
			room: "Workshop 1",
		}),
		session({
			title: "Tea tasting",
			time: "16:30",
			minutes: 60,
			type: "sos",
			languages: ["en"],
			room: "Tea House",
		}),
		session({
			title: "Jam hour",
			time: "17:00",
			minutes: 90,
			type: "other",
			languages: ["en"],
			room: "Jam Table",
		}),
		session({
			title: "Kids robots",
			time: "17:30",
			minutes: 30,
			type: "sos",
			languages: ["en"],
			room: "Kidspace",
		}),
		session({
			title: "Radio night",
			time: "18:30",
			minutes: 30,
			type: "assembly",
			languages: ["nl"],
			room: "Sendezentrum",
		}),
		session({
			title: "Night puzzle",
			time: "19:00",
			minutes: 60,
			type: "assembly",
			languages: ["en"],
			room: "Workshop 2",
		}),
		session({
			title: "Morning stretch",
			day: 2,
			time: "10:00",
			minutes: 30,
			type: "sos",
			languages: ["en"],
			room: "Tea House",
			interpretations: ["fr"],
		}),
	],
};

const BROWSING = [
	"Lockpicking basics",
	"Firmware archaeology",
	"Quiet hour",
	"Mesh networks",
	"Badge soldering",
	"Tea tasting",
	"Jam hour",
	"Kids robots",
	"Radio night",
	"Night puzzle",
];
const FINISHED_OFFICIAL = [
	"Opening Ceremony",
	"Firmware archaeology",
	"Mesh networks",
];
const GERMAN_ONLY = "Löten für Anfänger";

const SEARCH_FIELDS = [
	"Title",
	"Date",
	"Type",
	"Duration",
	"Room",
	"Description",
	"Language",
	"Speakers",
	"Track",
	"Recording",
	"Translated into",
	"Format",
	"Hosted by",
];

const titles = (page: Page) =>
	page.getByRole("main").getByRole("heading", { level: 3 });
const searchBox = (page: Page) =>
	page.getByRole("searchbox", { name: /^Search sessions/ });
const sidebar = (page: Page) =>
	page.getByRole("complementary", { name: "Day and filters" });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Filters" });
const panel = (page: Page) => page.getByRole("dialog", { name: "Fields" });
const scope = (page: Page) => page.getByRole("button", { name: /^In / });
const emptyHeading = (page: Page) =>
	page
		.getByRole("main")
		.getByRole("heading", { level: 2, name: /Nothing|over/ });
const button = (page: Page | Locator, name: string) =>
	page.getByRole("button", { name, exact: true });
const fieldSwitch = (page: Page, name: string) =>
	panel(page).getByRole("checkbox", { name, exact: true });
const option = (within: Locator, name: string) =>
	within.getByRole("checkbox", { name: new RegExp(`^${name}`) });
const facet = (within: Locator, name: string) =>
	within.getByRole("button", { name: new RegExp(`^${name}`) });
const counted = (name: string, count: number) =>
	new RegExp(`^${name}\\s*${count}$`);
const day = (page: Page, index: number) =>
	page.getByRole("button", { name: new RegExp(`^Day ${index}`) });

const message = async (page: Page, text: string) =>
	expect(page.getByRole("main").getByText(text, { exact: true })).toBeVisible();

async function open(page: Page, search = "", payload: unknown = schedule) {
	await mockSessions(page, payload);
	await openApp(page, search);
	await expect(page.getByRole("group", { name: "Day" })).toContainText("Day 1");
}

async function closePanel(page: Page) {
	await page.keyboard.press("Escape");
	await expect(panel(page)).toBeHidden();
}

async function searchOnly(page: Page, label: string) {
	await scope(page).click();
	await fieldSwitch(page, `Search in ${label}`).check();
	for (const other of SEARCH_FIELDS) {
		if (other !== label) {
			await fieldSwitch(page, `Search in ${other}`).uncheck();
		}
	}
	await closePanel(page);
}

test.beforeEach(async ({ page }) => {
	await fixClock(page, NOON);
});

test("offers finished sessions only when one passes the filters", async ({
	page,
	viewport,
}) => {
	const phone = (viewport?.width ?? 0) < 1080;
	const type = (phone ? sheet(page) : sidebar(page)).getByRole("group", {
		name: "Type",
	});
	const setTypes = async (names: string[], on: boolean) => {
		if (phone) await button(page, "Filters").click();
		for (const name of names) await option(type, name).setChecked(on);
		if (!phone) return;
		await page.keyboard.press("Escape");
		await expect(sheet(page)).toBeHidden();
	};
	const finished = button(page.getByRole("main"), "Show finished sessions");
	await page.goto(`${DEBUG_URL}/?debug=day-over`);
	await expect(emptyHeading(page)).toHaveText("Day 1 is over");

	await setTypes(["Official", "Assembly", "Self-organized", "Other"], false);
	await expect(emptyHeading(page)).toHaveText("Nothing here");
	await message(page, "Your filters hide every session.");
	await expect(finished).toHaveCount(0);

	await setTypes(["Other"], true);
	await expect(emptyHeading(page)).toHaveText("Day 1 is over");
	await finished.click();
	await expect(titles(page)).toHaveText(["Miniatur Wunderland"]);
});

test.describe("one press on an empty screen leads to sessions", () => {
	const filters = async (page: Page, change: (within: Locator) => unknown) => {
		if ((page.viewportSize()?.width ?? 0) >= 1080) {
			await change(sidebar(page));
			return;
		}
		await button(page, "Filters").click();
		await change(sheet(page));
		await page.keyboard.press("Escape");
		await expect(sheet(page)).toBeHidden();
	};
	const hideTypes =
		(...names: string[]) =>
		async (within: Locator) => {
			const type = within.getByRole("group", { name: "Type" });
			for (const name of names) await option(type, name).uncheck();
		};
	const ALL = ["Official", "Assembly", "Self-organized", "Other"];
	const press = async (page: Page, action: string, title?: string) => {
		await button(page.getByRole("main"), action).click();
		await expect(emptyHeading(page)).toHaveCount(0);
		if (title) await expect(titles(page)).toHaveText([title]);
		await expect(
			page.getByRole("main").locator("[data-session]").first(),
		).toBeFocused();
		await expect(page.locator(".result-status").first()).toHaveText(
			title ? "1 session" : /^\d+ sessions$/,
		);
	};

	test("on a day without sessions, with every type off", async ({ page }) => {
		await page.goto(`${DEBUG_URL}/?debug=empty-day`);
		await filters(page, hideTypes(...ALL));
		await message(page, "The schedule has no sessions on Day 4.");

		await press(page, "Go to Day 1 with all sessions");
		await expect(day(page, 1)).toHaveAttribute("aria-pressed", "true");
	});

	test("in the Fahrplan, with hidden matches outside the main halls", async ({
		page,
	}) => {
		await page.goto(`${DEBUG_URL}/?debug=sample&view=plan&q=Nudeln`);
		await message(page, "1 match is hidden by your filters.");

		await press(page, "Show them in the list", "Nudeln Hacken");
		await expect(searchBox(page)).toHaveValue("Nudeln");
	});

	test("in the List, with hidden matches in another field", async ({
		page,
	}) => {
		await open(page);
		await filters(page, hideTypes("Assembly"));
		await searchBox(page).fill("dutch");
		await message(
			page,
			"Nothing in the fields you search, but 1 session matches in another field.",
		);

		await press(page, "Search every field and show them", "Radio night");
	});

	test("in the Fahrplan, on a day without sessions in the main halls", async ({
		page,
	}) => {
		await open(page, "?view=plan&day=2");
		await filters(page, hideTypes(...ALL));
		await message(page, "The main halls have no sessions on Day 2.");

		await press(page, "Show the list with all sessions", "Morning stretch");
	});

	test("in the Fahrplan, with chosen rooms and main halls that are empty", async ({
		page,
	}) => {
		await open(page, "?view=plan");
		await filters(page, async (within) => {
			await facet(within, "Room").click();
			await option(within, "Hexenhaus").check();
		});
		await day(page, 2).click();
		await message(page, "None of the rooms you chose has a session on Day 2.");

		await press(page, "Show the list with all sessions", "Morning stretch");
	});
});

test("shows finished sessions with all others once the day is over", async ({
	page,
	viewport,
}) => {
	const phone = (viewport?.width ?? 0) < 1080;
	const type = (phone ? sheet(page) : sidebar(page)).getByRole("group", {
		name: "Type",
	});
	const showAll = button(page.getByRole("main"), "Show all sessions");
	const start = async (search = "") => {
		await page.goto(`${DEBUG_URL}/?debug=day-over${search}`);
		await expect(emptyHeading(page)).toBeVisible();
	};

	await start();
	if (phone) await button(page, "Filters").click();
	for (const name of ["Official", "Assembly", "Self-organized", "Other"]) {
		await option(type, name).uncheck();
	}
	if (phone) await page.keyboard.press("Escape");
	await message(page, "Your filters hide every session.");
	await showAll.click();
	await expect(emptyHeading(page)).toHaveCount(0);
	await expect(titles(page).first()).toBeVisible();

	await start("&q=zeppelin");
	await message(page, "No session on Day 1 matches “zeppelin”.");
	await showAll.click();
	await expect(emptyHeading(page)).toHaveCount(0);
	await expect(titles(page).first()).toBeVisible();
});

test.describe("desktop", () => {
	test.skip(({ viewport }) => (viewport?.width ?? 0) < 1080, "desktop layout");

	test.describe("search", () => {
		test("finds every word in any order, whatever its case", async ({
			page,
		}) => {
			await open(page);
			await expect(titles(page)).toHaveText(BROWSING);

			await searchBox(page).fill("TINKER firmware");
			await expect(titles(page)).toHaveText(["Firmware archaeology"]);

			await searchBox(page).fill("tinker lockpicking");
			await expect(titles(page)).toHaveCount(0);
		});

		test("includes finished sessions, which browsing leaves out", async ({
			page,
		}) => {
			await open(page);
			await expect(titles(page)).toHaveText(BROWSING);

			await searchBox(page).fill("ceremony");
			await expect(titles(page)).toHaveText(["Opening Ceremony"]);

			await searchBox(page).fill("");
			await expect(titles(page)).toHaveText(BROWSING);
		});

		const scopes = [
			["Title", "In title", "archaeology", ["Firmware archaeology"]],
			["Date", "In date", "sunday 12:30", ["Firmware archaeology"]],
			[
				"Type",
				"In type",
				"assembly",
				[
					"Lockpicking basics",
					"Badge soldering",
					"Radio night",
					"Night puzzle",
				],
			],
			["Duration", "In duration", "2 h 30", ["Quiet hour"]],
			["Room", "In room", "hexenhaus", ["Lockpicking basics"]],
			["Description", "In description", "padlocks", ["Lockpicking basics"]],
			["Language", "In language", "dutch", ["Radio night"]],
			["Speakers", "In speakers", "grace", ["Mesh networks"]],
			["Track", "In track", "hardware", ["Firmware archaeology"]],
			["Recording", "In recording", "not recorded", ["Firmware archaeology"]],
			["Format", "In format", "workshop", ["Lockpicking basics"]],
			["Hosted by", "In host", "c-base", ["Mesh networks"]],
		] as const;

		for (const [field, label, term, found] of scopes) {
			test(`searches only ${field} when it alone is ticked`, async ({
				page,
			}) => {
				await open(page);
				await searchOnly(page, field);
				await expect(scope(page)).toHaveText(label);

				await searchBox(page).fill(term);
				await expect(titles(page)).toHaveText([...found]);

				await searchOnly(page, field === "Title" ? "Room" : "Title");
				await expect(titles(page)).toHaveCount(0);
				await expect(page.getByRole("main")).toContainText(
					"Nothing in the fields you search",
				);
			});
		}

		test("searches the translation languages when they alone are ticked", async ({
			page,
		}) => {
			await open(page);
			await searchOnly(page, "Translated into");
			await expect(scope(page)).toHaveText("In translation");

			await day(page, 2).click();
			await searchBox(page).fill("french");
			await expect(titles(page)).toHaveText(["Morning stretch"]);
		});

		test("clears the search and returns to the field", async ({ page }) => {
			await open(page);
			const clear = button(page, "Clear search");
			await expect(clear).toHaveCount(0);

			await searchBox(page).fill("tinker");
			await clear.click();

			await expect(searchBox(page)).toHaveValue("");
			await expect(searchBox(page)).toBeFocused();
			await expect(clear).toHaveCount(0);
			await expect(titles(page)).toHaveText(BROWSING);
		});

		test("names its scope by the number of fields searched", async ({
			page,
		}) => {
			await open(page);
			await expect(scope(page)).toHaveText("In 6 fields");

			await scope(page).click();
			await fieldSwitch(page, "Search in Track").uncheck();
			await expect(scope(page)).toHaveText("In 5 fields");

			for (const field of SEARCH_FIELDS) {
				await fieldSwitch(page, `Search in ${field}`).check();
			}
			await expect(scope(page)).toHaveText("In all fields");
		});

		test("searches what the table shows on request", async ({ page }) => {
			await open(page);
			await scope(page).click();
			await fieldSwitch(page, "Description as a table column").uncheck();
			await button(panel(page), "Search only what the table shows").click();

			await expect(fieldSwitch(page, "Search in Type")).toBeChecked();
			await expect(fieldSwitch(page, "Search in Speakers")).not.toBeChecked();
			await expect(scope(page)).toHaveText("In 5 fields");
		});
	});

	test.describe("search messages", () => {
		test("says that the filters hide the only match and shows it", async ({
			page,
		}) => {
			await open(page);
			await searchBox(page).fill("Löten");

			await expect(emptyHeading(page)).toHaveText("Nothing here");
			await message(page, "1 match is hidden by your filters.");

			await button(page, "Show them").click();
			await expect(titles(page)).toHaveText([GERMAN_ONLY]);
			await expect(searchBox(page)).toHaveValue("Löten");
			await expect(option(sidebar(page), "German")).toBeChecked();
		});

		test("counts several hidden matches", async ({ page }) => {
			await open(page);
			await option(sidebar(page), "Assembly").uncheck();
			await option(sidebar(page), "Self-organized").uncheck();
			await searchBox(page).fill("solder");

			await message(page, "2 matches are hidden by your filters.");
			await button(page, "Show them").click();
			await expect(titles(page)).toHaveText([GERMAN_ONLY, "Badge soldering"]);
		});

		test("adds a banner when the filters hide further matches", async ({
			page,
		}) => {
			await open(page);
			await searchBox(page).fill("badge");
			await expect(titles(page)).toHaveText([
				"Firmware archaeology",
				"Badge soldering",
			]);
			await message(page, "1 more match is hidden by your filters.");

			await option(sidebar(page), "Assembly").uncheck();
			await message(page, "2 more matches are hidden by your filters.");

			await button(page, "Show them").click();
			await expect(titles(page)).toHaveText([
				"Firmware archaeology",
				GERMAN_ONLY,
				"Badge soldering",
			]);
			await expect(button(page, "Show them")).toHaveCount(0);
		});

		test("points to a match in a field that is not searched", async ({
			page,
		}) => {
			await open(page);
			await searchBox(page).fill("dutch");
			await message(
				page,
				"Nothing in the fields you search, but 1 session matches in another field.",
			);

			await button(page, "Search every field").click();
			await expect(titles(page)).toHaveText(["Radio night"]);
			await expect(scope(page)).toHaveText("In all fields");
		});

		test("counts several matches in other fields", async ({ page }) => {
			await open(page);
			await searchBox(page).fill("self-organized");

			await message(
				page,
				"Nothing in the fields you search, but 3 sessions match in another field.",
			);
		});

		test("says that nothing matches and shows every session again", async ({
			page,
		}) => {
			await open(page);
			await option(sidebar(page), "Official").uncheck();
			await searchBox(page).fill("zeppelin");

			await message(page, "No session on Day 1 matches “zeppelin”.");
			await button(page, "Show all sessions").click();

			await expect(searchBox(page)).toHaveValue("");
			await expect(option(sidebar(page), "Official")).toBeChecked();
			await expect(titles(page)).toHaveCount(BROWSING.length + 1);
		});
	});

	test.describe("empty states", () => {
		test("explains that nothing is saved yet", async ({ page }) => {
			await open(page);
			await button(page, "Saved 0").click();

			await message(page, "You have not saved any sessions on Day 1 yet.");
			await button(page, "Show all sessions").click();

			await expect(button(page, "Saved 0")).toHaveAttribute(
				"aria-pressed",
				"false",
			);
			await expect(titles(page)).toHaveCount(BROWSING.length + 1);
		});

		test("explains that the filters hide every session", async ({ page }) => {
			await open(page);
			for (const type of ["Official", "Assembly", "Self-organized", "Other"]) {
				const group = sidebar(page).getByRole("group", { name: "Type" });
				await option(group, type).uncheck();
			}

			await message(page, "Your filters hide every session.");
			await button(page, "Show all sessions").click();
			await expect(titles(page)).toHaveCount(BROWSING.length + 1);
		});

		test("leads from a day without sessions to one that has some", async ({
			page,
		}) => {
			await open(page);
			await day(page, 3).click();

			await message(page, "The schedule has no sessions on Day 3.");
			await button(page, "Go to Day 2").click();
			await expect(titles(page)).toHaveText(["Morning stretch"]);
		});

		test("offers the finished sessions when the day is over", async ({
			page,
		}) => {
			await fixClock(page, "2026-12-28T05:30:00+01:00");
			await open(page, "?day=1");

			await expect(emptyHeading(page)).toHaveText("Day 1 is over");
			await message(page, "All of its sessions have finished.");
			await button(page, "Show finished sessions").click();

			await expect(titles(page)).toHaveCount(11);
		});

		for (const view of ["List", "Table"]) {
			test(`offers the finished sessions when only they match in the ${view}`, async ({
				page,
			}) => {
				await fixClock(page, "2026-12-27T17:00:00+01:00");
				await open(page);
				await button(page, view).click();
				const type = sidebar(page).getByRole("group", { name: "Type" });
				for (const name of ["Assembly", "Self-organized", "Other"]) {
					await option(type, name).uncheck();
				}

				await message(page, "Every session that matches has finished.");
				await button(page, "Show finished sessions").click();

				for (const title of FINISHED_OFFICIAL) {
					await expect(
						page.getByRole("main").getByText(title, { exact: true }).first(),
					).toBeVisible();
				}
				for (const name of ["Assembly", "Self-organized", "Other"]) {
					await expect(option(type, name)).not.toBeChecked();
				}
				await expect(option(type, "Official")).toBeChecked();
			});
		}

		test("offers the list when the main halls are empty", async ({ page }) => {
			await open(page);
			await day(page, 2).click();
			await button(page, "Fahrplan").click();

			await message(page, "The main halls have no sessions on Day 2.");
			await button(page, "Show the list").click();
			await expect(titles(page)).toHaveText(["Morning stretch"]);
		});
	});

	test.describe("filters", () => {
		test("count the sessions still to come, or all with finished ones shown", async ({
			page,
		}) => {
			await open(page);
			const filters = sidebar(page);
			const counts = [
				["English", 8, 9],
				["German", 2, 2],
				["Other / unspecified", 2, 2],
				["Official", 2, 3],
				["Assembly", 4, 4],
				["Self-organized", 3, 3],
			] as const;
			const language = filters.getByRole("group", { name: "Language" });
			const type = filters.getByRole("group", { name: "Type" });
			const row = (name: string) =>
				["English", "German", "Other / unspecified"].includes(name)
					? option(language, name)
					: option(type, name);

			for (const [name, toCome] of counts) {
				await expect(row(name)).toHaveAccessibleName(counted(name, toCome));
			}
			await filters.getByRole("checkbox", { name: "Show finished" }).check();
			for (const [name, , all] of counts) {
				await expect(row(name)).toHaveAccessibleName(counted(name, all));
			}
			await expect(titles(page)).toHaveCount(BROWSING.length + 1);
		});

		test("count the sample schedule by type", async ({ page }) => {
			await open(page, "", sample);
			const toCome = sample.sessions.filter(
				(s) =>
					s.day === 1 &&
					Date.parse(s.start) + s.minutes * 60_000 > Date.parse(NOON),
			);
			const type = sidebar(page).getByRole("group", { name: "Type" });

			for (const [name, key] of [
				["Official", "official"],
				["Assembly", "assembly"],
				["Self-organized", "sos"],
				["Other", "other"],
			] as const) {
				const count = toCome.filter((s) => s.type === key).length;
				await expect(option(type, name)).toHaveAccessibleName(
					counted(name, count),
				);
			}
		});

		test("include the languages that are ticked", async ({ page }) => {
			await open(page);
			const language = sidebar(page).getByRole("group", { name: "Language" });
			await expect(option(language, "English")).toBeChecked();
			await expect(option(language, "German")).not.toBeChecked();
			await expect(option(language, "Other / unspecified")).toBeChecked();

			await option(language, "English").uncheck();
			await expect(titles(page)).toHaveText(["Quiet hour", "Radio night"]);

			await option(language, "German").check();
			await expect(titles(page)).toHaveText([
				GERMAN_ONLY,
				"Quiet hour",
				"Mesh networks",
				"Radio night",
			]);
		});

		test("add up across sections, with alternatives inside one", async ({
			page,
		}) => {
			await open(page);
			const filters = sidebar(page);
			const length = facet(filters, "Duration");
			await expect(length).toHaveText(/Any$/);
			await expect(length).toHaveAttribute("aria-expanded", "false");

			await length.click();
			await expect(length).toHaveAttribute("aria-expanded", "true");
			await expect(option(filters, "Up to 30 min")).toHaveAccessibleName(
				counted("Up to 30 min", 3),
			);
			await option(filters, "Up to 30 min").check();
			await expect(length).toHaveText(/Up to 30 min$/);
			await expect(titles(page)).toHaveText([
				"Badge soldering",
				"Kids robots",
				"Radio night",
			]);

			await option(filters, "Over 2 h").check();
			await expect(length).toHaveText(/2 chosen$/);
			await expect(titles(page)).toHaveText([
				"Quiet hour",
				"Badge soldering",
				"Kids robots",
				"Radio night",
			]);

			await option(filters, "Assembly").uncheck();
			await expect(titles(page)).toHaveText(["Quiet hour", "Kids robots"]);
		});

		test("keep one section open at a time", async ({ page }) => {
			await open(page);
			const filters = sidebar(page);
			await facet(filters, "Duration").click();
			await facet(filters, "Track").click();

			await expect(facet(filters, "Duration")).toHaveAttribute(
				"aria-expanded",
				"false",
			);
			await expect(option(filters, "Over 2 h")).toHaveCount(0);
			await expect(option(filters, "Hardware")).toBeVisible();
		});

		test("give a list of more than ten values a search box", async ({
			page,
		}) => {
			await open(page);
			const filters = sidebar(page);
			await facet(filters, "Duration").click();
			await expect(filters.getByRole("searchbox")).toHaveCount(0);

			await facet(filters, "Room").click();
			const find = filters.getByRole("searchbox", { name: "Find in room" });
			await find.fill("WORKSHOP");
			await expect(option(filters, "Workshop")).toHaveCount(2);
			await expect(option(filters, "Hexenhaus")).toHaveCount(0);

			await day(page, 2).click();
			await expect(find).toHaveCount(0);
			await expect(option(filters, "Tea House")).toBeVisible();
		});

		test("say when the text in a section matches no value", async ({
			page,
		}) => {
			await open(page);
			const filters = sidebar(page);
			await facet(filters, "Room").click();
			await filters
				.getByRole("searchbox", { name: "Find in room" })
				.fill("zeppelin");

			await expect(filters.getByText("Nothing matches.")).toBeVisible();
		});

		const leaving = [
			["the next value", "Room", "Chill Room", "Tea House"],
			["the previous value", "Room", "Workshop 2", "Tea House"],
			["the section's button", "Track", "Hardware", null],
		] as const;

		for (const [target, section, value, neighbour] of leaving) {
			test(`drop an unticked value without sessions and focus ${target}`, async ({
				page,
			}) => {
				await open(page);
				const filters = sidebar(page);
				await facet(filters, section).click();
				await option(filters, value).check();
				await day(page, 2).click();
				await expect(option(filters, value)).toHaveAccessibleName(
					counted(value, 0),
				);

				await option(filters, value).click();

				await expect(option(filters, value)).toHaveCount(0);
				await expect(
					neighbour ? option(filters, neighbour) : facet(filters, section),
				).toBeFocused();
			});
		}

		test("reset to the start values", async ({ page }) => {
			await open(page);
			const filters = sidebar(page);
			const reset = button(filters, "Reset");
			await expect(reset).toHaveCount(0);

			await option(filters, "German").check();
			await option(filters, "Official").uncheck();
			await facet(filters, "Duration").click();
			await option(filters, "Over 2 h").check();
			await reset.click();

			await expect(reset).toHaveCount(0);
			await expect(button(filters, "Edit filters")).toBeFocused();
			await expect(option(filters, "German")).not.toBeChecked();
			await expect(option(filters, "Official")).toBeChecked();
			await expect(facet(filters, "Duration")).toHaveText(/Any$/);
			await expect(titles(page)).toHaveText(BROWSING);
		});

		test("offer Reset for finished sessions alone", async ({ page }) => {
			await open(page);
			const filters = sidebar(page);
			const finished = filters.getByRole("checkbox", { name: "Show finished" });
			await finished.check();
			await button(filters, "Reset").click();

			await expect(finished).not.toBeChecked();
			await expect(titles(page)).toHaveText(BROWSING);
		});

		test("hide nothing while switched off, and come back as they were", async ({
			page,
		}) => {
			await open(page);
			const filters = sidebar(page);
			await facet(filters, "Room").click();
			await option(filters, "Hexenhaus").check();
			await option(filters, "Assembly").uncheck();
			await option(filters, "Assembly").check();
			await option(filters, "Self-organized").uncheck();
			await expect(titles(page)).toHaveText(["Lockpicking basics"]);

			await button(filters, "Edit filters").click();
			await fieldSwitch(page, "Filter by Room").uncheck();
			await fieldSwitch(page, "Filter by Type").uncheck();
			await expect(facet(filters, "Room")).toHaveCount(0);
			await expect(filters.getByRole("group", { name: "Type" })).toHaveCount(0);
			await expect(titles(page)).toHaveText(BROWSING);
			await expect(button(filters, "Reset")).toHaveCount(0);

			await fieldSwitch(page, "Filter by Type").check();
			await fieldSwitch(page, "Filter by Room").check();
			await expect(option(filters, "Hexenhaus")).toBeChecked();
			await expect(option(filters, "Self-organized")).not.toBeChecked();
			await expect(titles(page)).toHaveText(["Lockpicking basics"]);
		});

		test("open the section of a filter that is switched on", async ({
			page,
		}) => {
			await open(page);
			await button(sidebar(page), "Edit filters").click();
			await fieldSwitch(page, "Filter by Format").check();

			await expect(facet(sidebar(page), "Format")).toHaveAttribute(
				"aria-expanded",
				"true",
			);
			await expect(option(sidebar(page), "Workshop")).toBeVisible();
		});
	});

	test.describe("Fields panel", () => {
		test("opens from the sidebar, the search field and the table", async ({
			page,
		}) => {
			await open(page);
			await button(sidebar(page), "Edit filters").click();
			await expect(panel(page)).toBeVisible();
			await closePanel(page);

			await scope(page).click();
			await expect(panel(page)).toBeVisible();
			await expect(scope(page)).toHaveAttribute("aria-expanded", "true");
			await button(page, "Close the field list").click({
				position: { x: 5, y: 500 },
			});
			await expect(panel(page)).toBeHidden();
			await expect(scope(page)).toHaveAttribute("aria-expanded", "false");

			await button(page, "Table").click();
			await button(page, "Fields").click();
			await expect(panel(page)).toBeVisible();
		});

		test("says on Edit filters whether it is open", async ({ page }) => {
			await open(page);
			const edit = button(sidebar(page), "Edit filters");
			await expect(edit).toHaveAttribute("aria-expanded", "false");
			await edit.click();
			await expect(edit).toHaveAttribute("aria-expanded", "true");
		});

		test("closes when focus leaves it", async ({ page }) => {
			await open(page);
			await button(sidebar(page), "Edit filters").click();
			await fieldSwitch(page, "Search in Title").focus();
			await searchBox(page).focus();

			await expect(panel(page)).toBeHidden();
		});

		test("leaves out empty fields and marks those empty today", async ({
			page,
		}) => {
			await open(page);
			await scope(page).click();
			await expect(fieldSwitch(page, "Search in Title")).toBeVisible();
			await expect(fieldSwitch(page, "Search in Subtitle")).toHaveCount(0);
			await expect(fieldSwitch(page, "Filter by Title")).toHaveCount(0);
			await expect(fieldSwitch(page, "Filter by Description")).toHaveCount(0);

			const translated = panel(page).getByRole("row", {
				name: /^Translated into/,
			});
			await expect(translated).toContainText("empty today");
			await closePanel(page);
			await day(page, 2).click();
			await scope(page).click();
			await expect(translated).not.toContainText("empty today");
		});

		test("chooses the columns of the table", async ({ page }) => {
			await open(page);
			await button(page, "Table").click();
			const table = page.getByRole("table", {
				name: "Sessions on Sun 27 Dec",
			});
			const column = (name: string) =>
				table.getByRole("columnheader", { name, exact: true });
			await expect(column("Room")).toBeVisible();
			await expect(column("Speakers")).toHaveCount(0);

			await button(page, "Fields").click();
			await fieldSwitch(page, "Room as a table column").uncheck();
			await fieldSwitch(page, "Speakers as a table column").check();

			await expect(column("Room")).toHaveCount(0);
			await expect(column("Speakers")).toBeVisible();
		});

		test("resets the switches and keeps focus inside", async ({ page }) => {
			await open(page);
			await scope(page).click();
			const reset = button(panel(page), "Reset");
			await expect(reset).toHaveCount(0);

			await fieldSwitch(page, "Search in Speakers").uncheck();
			await fieldSwitch(page, "Filter by Room").uncheck();
			await reset.click();

			await expect(reset).toHaveCount(0);
			await expect(panel(page).getByRole("checkbox").first()).toBeFocused();
			await expect(fieldSwitch(page, "Search in Speakers")).toBeChecked();
			await expect(fieldSwitch(page, "Filter by Room")).toBeChecked();
		});

		const lastSwitches = [
			{
				use: "search field",
				name: (field: string) => `Search in ${field}`,
				reason: "Search needs at least one field.",
			},
			{
				use: "table column",
				name: (field: string) => `${field} as a table column`,
				reason: "The table needs at least one column.",
			},
		];

		for (const { use, name, reason } of lastSwitches) {
			const keepTitle = async (page: Page) => {
				await open(page);
				await button(page, "Table").click();
				await button(page, "Fields").click();
				for (const field of SEARCH_FIELDS.slice(1)) {
					await fieldSwitch(page, name(field)).uncheck();
				}
				// A table column with nothing to search in, so it is not among the search fields.
				if (use === "table column") {
					await fieldSwitch(page, name("Overlap")).uncheck();
				}
			};

			test(`keeps the last ${use} on`, async ({ page }) => {
				await keepTitle(page);
				const last = fieldSwitch(page, name("Title"));

				await last.click({ force: true });
				await expect(last).toBeChecked();
			});

			test(`says why the last ${use} stays on`, async ({ page }) => {
				await keepTitle(page);
				const last = fieldSwitch(page, name("Title"));

				await expect(last).toHaveAttribute("aria-disabled", "true");
				await expect(last).toHaveAccessibleDescription(reason);
			});
		}
	});

	test.describe("announcements and focus", () => {
		test("announce how many sessions are shown", async ({ page }) => {
			await open(page);
			const status = page.locator(".result-status");

			await searchBox(page).fill("badge");
			await expect(status).toHaveText("2 sessions");
			await searchBox(page).fill("padlocks");
			await expect(status).toHaveText("1 session");
			await searchBox(page).fill("zeppelin");
			await expect(status).toHaveText("Nothing here");
		});

		for (const [from, term] of [
			["the empty state", "Löten"],
			["the banner", "badge"],
		]) {
			test(`move to the revealed session after Show them in ${from}`, async ({
				page,
			}) => {
				await open(page);
				await searchBox(page).fill(term as string);
				await button(page, "Show them").click();

				await expect(button(page.getByRole("main"), GERMAN_ONLY)).toBeFocused();
			});
		}
	});
});

test.describe("phone", () => {
	test.skip(({ viewport }) => (viewport?.width ?? 0) >= 1080, "phone layout");

	const openSheet = async (page: Page) => {
		await button(page, "Filters").click();
		await expect(sheet(page)).toBeVisible();
	};
	const showButton = (page: Page) =>
		sheet(page).getByRole("button", { name: /^Show \d+ sessions?$/ });

	test("searches from the bottom bar and shows hidden matches", async ({
		page,
	}) => {
		await open(page);
		await expect(titles(page)).toHaveText(BROWSING);
		await searchBox(page).fill("badge");
		await expect(titles(page)).toHaveText([
			"Firmware archaeology",
			"Badge soldering",
		]);
		await message(page, "1 more match is hidden by your filters.");

		await button(page, "Show them").click();
		await expect(titles(page)).toHaveText([
			"Firmware archaeology",
			GERMAN_ONLY,
			"Badge soldering",
		]);
		await expect(button(page, "Show them")).toHaveCount(0);
	});

	test("explains each empty search and fixes it", async ({ page }) => {
		await open(page);
		await searchBox(page).fill("Löten");
		await message(page, "1 match is hidden by your filters.");
		await button(page, "Show them").click();
		await expect(titles(page)).toHaveText([GERMAN_ONLY]);

		await searchBox(page).fill("dutch");
		await message(
			page,
			"Nothing in the fields you search, but 1 session matches in another field.",
		);
		await button(page, "Search every field").click();
		await expect(titles(page)).toHaveText(["Radio night"]);

		await searchBox(page).fill("zeppelin");
		await message(page, "No session on Day 1 matches “zeppelin”.");
		await button(page, "Show all sessions").click();
		await expect(searchBox(page)).toHaveValue("");
		await expect(titles(page)).toHaveCount(BROWSING.length + 1);
	});

	test("offers the finished sessions when only they match", async ({
		page,
	}) => {
		await fixClock(page, "2026-12-27T17:00:00+01:00");
		await open(page);
		const others = ["Assembly", "Self-organized", "Other"];
		const type = sheet(page).getByRole("group", { name: "Type" });
		await openSheet(page);
		for (const name of others) await option(type, name).uncheck();
		await page.keyboard.press("Escape");
		await expect(sheet(page)).toBeHidden();

		await message(page, "Every session that matches has finished.");
		await button(page, "Show finished sessions").click();

		await expect(titles(page)).toHaveText(FINISHED_OFFICIAL);
		await openSheet(page);
		for (const name of others) {
			await expect(option(type, name)).not.toBeChecked();
		}
		await expect(option(type, "Official")).toBeChecked();
	});

	test("counts the sessions on the button that closes the filters", async ({
		page,
	}) => {
		await open(page);
		await openSheet(page);
		await expect(showButton(page)).toHaveText("Show 10 sessions");
		await expect(option(sheet(page), "English")).toHaveAccessibleName(
			counted("English", 8),
		);

		await option(sheet(page), "English").uncheck();
		await expect(showButton(page)).toHaveText("Show 2 sessions");
		await option(sheet(page), "Assembly").uncheck();
		await expect(showButton(page)).toHaveText("Show 1 session");

		await showButton(page).click();
		await expect(sheet(page)).toBeHidden();
		await expect(titles(page)).toHaveText(["Quiet hour"]);
	});

	test("resets the filters from the sheet", async ({ page }) => {
		await open(page);
		await openSheet(page);
		const reset = button(sheet(page), "Reset filters");
		const finished = sheet(page).getByRole("checkbox", {
			name: "Show finished sessions",
		});
		await expect(reset).toHaveCount(0);

		await finished.check();
		await expect(showButton(page)).toHaveText("Show 11 sessions");
		await option(sheet(page), "German").check();
		await reset.click();

		await expect(reset).toHaveCount(0);
		await expect(finished).not.toBeChecked();
		await expect(option(sheet(page), "German")).not.toBeChecked();
		await expect(showButton(page)).toHaveText("Show 10 sessions");
	});

	test("searches inside a long section and drops unused values", async ({
		page,
	}) => {
		await open(page);
		await openSheet(page);
		await facet(sheet(page), "Room").click();
		await sheet(page)
			.getByRole("searchbox", { name: "Find in room" })
			.fill("chill");
		await expect(option(sheet(page), "Hexenhaus")).toHaveCount(0);
		await option(sheet(page), "Chill Room").check();
		await expect(showButton(page)).toHaveText("Show 1 session");
		await showButton(page).click();

		await day(page, 2).click();
		await openSheet(page);
		await expect(option(sheet(page), "Chill Room")).toHaveAccessibleName(
			counted("Chill Room", 0),
		);
		await option(sheet(page), "Chill Room").click();

		await expect(option(sheet(page), "Chill Room")).toHaveCount(0);
		await expect(option(sheet(page), "Tea House")).toBeFocused();
		await expect(showButton(page)).toHaveText("Show 1 session");
	});

	test("changes what is searched and filtered from the sheet", async ({
		page,
	}) => {
		await open(page);
		await openSheet(page);
		const edit = button(sheet(page), "Edit filters");
		await expect(edit).toHaveAttribute("aria-expanded", "false");
		await edit.click();
		await expect(edit).toHaveAttribute("aria-expanded", "true");
		await expect(
			panel(page).getByRole("columnheader", { name: "Search in" }),
		).toBeVisible();
		await expect(
			panel(page).getByRole("columnheader", { name: "Show in table" }),
		).toHaveCount(0);

		await fieldSwitch(page, "Search in Language").check();
		await fieldSwitch(page, "Filter by Duration").uncheck();
		await button(panel(page), "Close").click();
		await expect(panel(page)).toBeHidden();
		await expect(facet(sheet(page), "Duration")).toHaveCount(0);
		await showButton(page).click();

		await searchBox(page).fill("dutch");
		await expect(titles(page)).toHaveText(["Radio night"]);

		await openSheet(page);
		await button(sheet(page), "Edit filters").click();
		await button(panel(page), "Reset").click();
		await button(panel(page), "Close").click();
		await expect(facet(sheet(page), "Duration")).toBeVisible();
	});

	test("announces a new result inside the Fields panel", async ({ page }) => {
		await open(page);
		await searchBox(page).fill("padlocks");
		await openSheet(page);
		await button(sheet(page), "Edit filters").click();
		const status = panel(page).locator(".result-status");
		await expect(status).toHaveText("");
		// Longer than the delay before an announcement.
		await page.waitForTimeout(700);
		await expect(status).toHaveText("");

		await fieldSwitch(page, "Search in Description").uncheck();
		await expect(status).toHaveText("Nothing here", { timeout: 2000 });
		await fieldSwitch(page, "Search in Description").check();
		await expect(status).toHaveText("1 session", { timeout: 2000 });
	});

	test("names the main halls when only sessions outside them have finished", async ({
		page,
	}) => {
		await page.goto(`${DEBUG_URL}/?debug=day-over&view=plan`);
		await expect(emptyHeading(page)).toHaveText("Day 1 is over");
		await openSheet(page);
		for (const name of ["Official", "Assembly", "Self-organized"]) {
			await option(sheet(page), name).uncheck();
		}
		await page.keyboard.press("Escape");
		await expect(sheet(page)).toBeHidden();

		await message(
			page,
			"None of the sessions that match is in the main halls.",
		);
		await button(page, "Show the list with finished sessions").click();
		await expect(titles(page)).toHaveText(["Miniatur Wunderland"]);
	});

	test("names the main halls while the day still runs, too", async ({
		page,
	}) => {
		await page.goto(
			`${DEBUG_URL}/?debug=sample&now=2026-12-27T20:30&view=plan`,
		);
		await openSheet(page);
		for (const name of ["Official", "Assembly", "Self-organized"]) {
			await option(sheet(page), name).uncheck();
		}
		await page.keyboard.press("Escape");
		await expect(sheet(page)).toBeHidden();

		await message(
			page,
			"None of the sessions that match is in the main halls.",
		);
		await button(page, "Show the list with finished sessions").click();
		await expect(titles(page)).toHaveText(["Miniatur Wunderland"]);
	});

	test("shows finished sessions in the main halls once the day is over", async ({
		page,
	}) => {
		await fixClock(page, "2026-12-28T05:30:00+01:00");
		await open(page, "?view=plan&day=2", {
			...schedule,
			sessions: [
				...schedule.sessions,
				session({
					title: "Attic tour",
					day: 2,
					time: "11:00",
					minutes: 30,
					type: "sos",
					languages: ["en"],
					room: "Attic",
				}),
			],
		});
		await openSheet(page);
		await facet(sheet(page), "Room").click();
		await option(sheet(page), "Attic").check();
		await page.keyboard.press("Escape");
		await expect(sheet(page)).toBeHidden();
		await day(page, 1).click();

		await message(page, "None of the rooms you chose has a session on Day 1.");
		await button(page, "Show the main halls").click();
		await expect(emptyHeading(page)).toHaveCount(0);
		await expect(titles(page)).toHaveText(FINISHED_OFFICIAL);
	});

	test("counts and explains the timetable's main halls", async ({ page }) => {
		await open(page, "?view=plan");
		await openSheet(page);
		await expect(showButton(page)).toHaveText("Show 2 sessions");
		await showButton(page).click();

		await searchBox(page).fill("lockpicking");
		await message(
			page,
			"None of the sessions that match is in the main halls.",
		);
		await button(page, "Show the list").click();
		await expect(titles(page)).toHaveText(["Lockpicking basics"]);
	});

	test("says when the text in a section matches no value", async ({ page }) => {
		await open(page);
		await openSheet(page);
		await facet(sheet(page), "Room").click();
		await sheet(page)
			.getByRole("searchbox", { name: "Find in room" })
			.fill("zeppelin");

		await expect(sheet(page).getByText("Nothing matches.")).toBeVisible();
	});
});
