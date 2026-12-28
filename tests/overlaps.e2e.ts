import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import type { Payload, Settings, WireSession } from "../src/core/types";
import sample from "../src/fixtures/sample-payload.json" with { type: "json" };
import {
	expect,
	fixClock,
	mockSessions,
	NOON,
	openApp,
	test,
} from "./support/app";

const real = sample as Payload;

const session = (
	id: string,
	title: string,
	start: string,
	minutes: number,
	room: string,
	more: Partial<WireSession> = {},
): WireSession => ({
	id,
	title,
	description: `What happens in the session called ${title}.`,
	start: `2026-12-${start}:00+01:00`,
	minutes,
	day: 1,
	room,
	type: "official",
	languages: ["en"],
	speakers: ["Ada Byron"],
	track: "Hardware",
	trackSlug: "hardware",
	recorded: null,
	interpretations: [],
	format: "Talk",
	url: `https://events.ccc.de/congress/2026/hub/en/event/${id}/`,
	...more,
});

const radios = session(
	"radios",
	"Radios on the railway",
	"27T13:00",
	60,
	"fork",
);
const locks = session("locks", "Lock picking basics", "27T13:30", 60, "access");
const maps = session("maps", "Maps without borders", "27T13:45", 40, "inspect");
const after = session("after", "Right after the locks", "27T14:30", 30, "fork");
const late = session("late", "Music until late", "27T23:30", 60, "fork");
const night = session("night", "Stars at night", "28T00:15", 40, "access");

// Without a description its desktop card has no line under the title.
const bare = { ...maps, id: "bare", title: "Bare tables", description: "" };

const PROGRAMME = [radios, locks, maps, after, late, night];

const VIEWS = ["list", "table", "plan"] as const;
type View = (typeof VIEWS)[number];

const isPhone = ({ viewport }: { viewport: { width: number } | null }) =>
	(viewport?.width ?? 0) < 1080;

const onPhone = (page: Page): boolean =>
	isPhone({ viewport: page.viewportSize() });

async function start(
	page: Page,
	{
		sessions = PROGRAMME,
		search = "",
		settings = {},
	}: {
		sessions?: WireSession[];
		search?: string;
		settings?: Partial<Settings>;
	} = {},
): Promise<void> {
	await page.addInitScript(
		(value) => {
			if (localStorage.getItem("sessions-settings") === null) {
				localStorage.setItem("sessions-settings", value);
			}
		},
		JSON.stringify({ version: 1, ...settings }),
	);
	await fixClock(page, NOON);
	await mockSessions(page, {
		version: 1,
		days: real.days,
		tracks: real.tracks,
		skipped: [],
		sessions,
	});
	await openApp(page, search);
	await expect(
		page.getByRole("main").locator("[data-session]").first(),
	).toBeVisible();
}

const ids = (...sessions: WireSession[]) => sessions.map(({ id }) => id);

const row = (page: Page, { id }: WireSession): Locator =>
	page
		.getByRole("main")
		.locator("article, tr")
		.filter({ has: page.locator(`[data-session="${id}"]`) });

const star = (page: Page, { title }: WireSession): Locator =>
	page
		.getByRole("main")
		.getByRole("button", { name: `Save: ${title}`, exact: true });

const savedToggle = (page: Page): Locator =>
	page.getByRole("button", { name: /^(Saved|Show saved only) \d+$/ });

const status = (page: Page): Locator =>
	page.locator(".result-status:not(dialog *)");

const markSelector = (page: Page, view: View): string => {
	const phone = onPhone(page);
	if (view === "table") {
		return phone ? ".phone-condensed__overlap" : ".table-view__overlap";
	}
	return view === "plan" && !phone ? ".plan-block__overlap" : ".overlap-line";
};

const mark = (page: Page, one: WireSession, view: View): Locator =>
	row(page, one).locator(markSelector(page, view));

interface Lost {
	share: string;
	tag: string;
	against: string;
}

const HALF_OF_RADIOS: Lost = {
	share: "30 of 60 min",
	tag: "30 min overpap",
	against: locks.title,
};
const HALF_OF_LOCKS: Lost = { ...HALF_OF_RADIOS, against: radios.title };

async function expectMark(
	page: Page,
	one: WireSession,
	view: View,
	{ share, tag, against }: Lost,
): Promise<void> {
	const found = mark(page, one, view);
	const selector = markSelector(page, view);
	if (selector === ".overlap-line") {
		await expect(found.locator(".overlap-line__tag")).toHaveText(tag);
		await expect(found.locator(".overlap-line__against")).toHaveText(against);
	} else if (selector === ".table-view__overlap") {
		await expect(found.locator("strong")).toHaveText(share);
		await expect(found.locator(".table-view__text")).toHaveText(against);
	} else {
		await expect(found).toHaveText(`${share} overpap`);
	}
}

// Only the wide Table says anything about a session that is not saved.
async function expectIfSaved(
	page: Page,
	one: WireSession,
	view: View,
	share: string,
): Promise<void> {
	await expect(mark(page, one, view)).toHaveCount(0);
	await expect(row(page, one).locator(".table-view__if-saved")).toHaveText(
		view === "table" && !onPhone(page) ? [`${share} if saved`] : [],
	);
}

// The phone's sheet after a star in the List or the Fahrplan covers everything else.
async function keepAll(page: Page): Promise<void> {
	const sheet = page.locator("dialog.phone-just-saved");
	await sheet.getByRole("button", { name: "Keep all" }).click();
	await expect(sheet).toBeHidden();
}

async function saveOverlapping(page: Page, one: WireSession): Promise<void> {
	await star(page, one).click();
	if (onPhone(page)) await keepAll(page);
}

// Condensed rows have no star, so there the details are opened and closed again.
async function toggleSaved(
	page: Page,
	one: WireSession,
	view: View,
): Promise<void> {
	if (view !== "table" || !onPhone(page)) {
		await star(page, one).click();
		return;
	}
	await row(page, one).locator("[data-session]").click();
	const details = page.getByRole("dialog", { name: "Session details" });
	await details.getByRole("button", { name: /^Saved?$/ }).click();
	await details.getByRole("button", { name: "All sessions" }).click();
	await expect(details).toBeHidden();
}

for (const view of VIEWS) {
	test.describe(`${view} view`, () => {
		const search = `?view=${view}`;

		test("marks saved sessions that overpap, and only the wide Table the others", async ({
			page,
		}) => {
			await start(page, {
				search,
				settings: { saved: ids(radios, locks, late, night) },
			});

			await expectMark(page, radios, view, HALF_OF_RADIOS);
			await expectMark(page, locks, view, HALF_OF_LOCKS);
			await expectMark(page, late, view, {
				share: "15 of 60 min",
				tag: "15 min overpap",
				against: night.title,
			});
			await expectMark(page, night, view, {
				share: "15 of 40 min",
				tag: "15 min overpap",
				against: late.title,
			});
			await expectIfSaved(page, maps, view, "All 40 min");
			await expect(mark(page, after, view)).toHaveCount(0);
		});

		test("the marks come and go with each save", async ({ page }) => {
			await start(page, {
				search,
				sessions: [...PROGRAMME, { ...bare, room: "modify" }],
				settings: { saved: ids(radios) },
			});
			await expect(mark(page, radios, view)).toHaveCount(0);
			await expectIfSaved(page, locks, view, "30 of 60 min");

			await toggleSaved(page, locks, view);
			if (onPhone(page) && view !== "table") await keepAll(page);
			await expectMark(page, radios, view, HALF_OF_RADIOS);
			await expectMark(page, locks, view, HALF_OF_LOCKS);
			await expectIfSaved(page, maps, view, "All 40 min");
			await expectIfSaved(page, bare, view, "All 40 min");

			await toggleSaved(page, locks, view);
			await expect(mark(page, radios, view)).toHaveCount(0);
			await expectIfSaved(page, locks, view, "30 of 60 min");
			await expectIfSaved(page, maps, view, "15 of 40 min");
		});

		test("does not mark sessions that only touch", async ({ page }) => {
			await start(page, { search, settings: { saved: ids(locks, after) } });

			await expect(mark(page, locks, view)).toHaveCount(0);
			await expect(mark(page, after, view)).toHaveCount(0);
		});

		for (const theme of ["light", "dark"] as const) {
			test(`has no axe findings in the ${theme} theme`, async ({ page }) => {
				await start(page, {
					search,
					settings: { theme, saved: ids(radios, locks) },
				});
				await expectMark(page, radios, view, HALF_OF_RADIOS);
				const marked = await new AxeBuilder({ page }).analyze();
				expect(marked.violations).toEqual([]);

				await savedToggle(page).click();
				await expect(savedToggle(page)).toHaveAttribute("aria-pressed", "true");
				const savedOnly = await new AxeBuilder({ page }).analyze();
				expect(savedOnly.violations).toEqual([]);
			});
		}

		test("a long German title stays inside at the narrowest widths and with text twice as large", async ({
			page,
			viewport,
		}) => {
			const long = {
				...locks,
				title:
					"Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichen für Fortgeschrittene und Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz",
			};
			await start(page, {
				search,
				sessions: [radios, long, maps],
				settings: { saved: ids(radios, long) },
			});
			const sizes = isPhone({ viewport })
				? { 320: 16, 360: 16, 390: 32 }
				: { 1080: 16, 1152: 16, 1440: 32 };
			for (const [width, textSize] of Object.entries(sizes)) {
				await page.setViewportSize({ width: Number(width), height: 780 });
				await page.evaluate((size) => {
					document.documentElement.style.fontSize = `${size}px`;
				}, textSize);
				await expectMark(page, long, view, HALF_OF_LOCKS);
				await expect
					.poll(() =>
						page.evaluate(
							() => document.documentElement.scrollWidth - window.innerWidth,
						),
					)
					.toBeLessThanOrEqual(0);
				const inside = await mark(page, long, view).evaluate((element) => {
					const box = element.getBoundingClientRect();
					const own = element.closest("article, tr")?.getBoundingClientRect();
					return own && box.left >= own.left && box.right <= own.right + 1;
				});
				expect(inside).toBe(true);
			}
		});
	});
}

for (const view of ["table", "plan"] as const) {
	test(`the ${view} view keeps the marks with Saved on`, async ({ page }) => {
		await start(page, {
			search: `?view=${view}`,
			settings: { saved: ids(radios, locks, after) },
		});
		await savedToggle(page).click();
		await expectMark(page, radios, view, HALF_OF_RADIOS);
		await expectMark(page, locks, view, HALF_OF_LOCKS);
		await expect(mark(page, after, view)).toHaveCount(0);

		await toggleSaved(page, radios, view);
		await expect(mark(page, locks, view)).toHaveCount(0);
	});
}

test.describe("the Saved view", () => {
	const summary = (page: Page) => page.locator(".saved-view__summary");
	const heading = (page: Page, name: string) =>
		page.getByRole("main").getByRole("heading", { name, exact: true });

	test("groups what overpaps, and keeps an unsaved row in place", async ({
		page,
	}) => {
		await start(page, { settings: { saved: ids(radios, locks, after) } });
		await savedToggle(page).click();

		await expect(summary(page)).toHaveText("3 sessions, 1 overpap");
		await expect(heading(page, "2 sessions overpap")).toBeVisible();
		await expect(heading(page, "No overpap")).toBeVisible();
		await expect(row(page, radios).locator("strong")).toHaveText(
			"30 of 60 min overpap",
		);

		await star(page, radios).click();
		await expect(row(page, radios)).toHaveClass(/is-unsaved/);
		await expect(summary(page)).toHaveText("2 sessions, no overpaps");
		await expect(heading(page, "No overpaps left here")).toBeVisible();
		await expect(row(page, locks).locator("strong")).toHaveCount(0);
	});

	test("keeps a group whose other session the filters hide, and says so", async ({
		page,
	}) => {
		const german = session(
			"german",
			"Nur auf Deutsch",
			"27T14:45",
			30,
			"access",
			{ languages: ["de"] },
		);
		await start(page, {
			sessions: [...PROGRAMME, german],
			settings: { saved: ids(radios, locks, after, german) },
		});
		await savedToggle(page).click();

		await expect(summary(page)).toHaveText("4 sessions, 2 overpaps");
		await expect(heading(page, "2 sessions overpap")).toHaveCount(2);
		await expect(row(page, german)).toHaveCount(0);
		await expect(page.locator(".saved-view__missed")).toHaveText(
			"1 hidden by the search or filters",
		);
	});
});

test("a saved row in the List counts the sessions when there are several", async ({
	page,
}) => {
	await start(page, { settings: { saved: ids(radios, locks, maps) } });
	await expectMark(page, locks, "list", {
		share: "55 of 60 min",
		tag: "55 min overpap",
		against: "2 sessions",
	});
});

test.describe("saving a session", () => {
	test("is announced with what it overpaps, and only then", async ({
		page,
	}) => {
		await start(page);
		await expect(status(page)).toHaveText("6 sessions");
		await star(page, radios).click();
		await saveOverlapping(page, locks);
		await expect(status(page)).toHaveText(
			"Saved. Overpaps with 1 saved session.",
		);
		await saveOverlapping(page, maps);
		await expect(status(page)).toHaveText(
			"Saved. Overpaps with 2 saved sessions.",
		);
		await star(page, maps).click();
		await expect(status(page)).toHaveText("");

		await saveOverlapping(page, maps);
		await expect(status(page)).toContainText("Saved.");
		await star(page, after).click();
		await expect(status(page)).toHaveText("");
	});

	test("says how many sessions are left when a star is removed with Saved on", async ({
		page,
	}) => {
		await start(page, {
			search: "?view=plan",
			settings: { saved: ids(radios) },
		});
		await saveOverlapping(page, locks);
		await expect(status(page)).toContainText("Saved.");
		await savedToggle(page).click();
		await expect(status(page)).toHaveText("2 sessions");
		await star(page, locks).click();
		await expect(status(page)).toHaveText("1 session");
	});

	test("is not announced again when the visitor comes back to the same choices", async ({
		page,
	}) => {
		await start(page, { settings: { saved: ids(radios) } });
		await saveOverlapping(page, locks);
		await expect(status(page)).toHaveText(
			"Saved. Overpaps with 1 saved session.",
		);
		const search = page.getByRole("searchbox", { name: /^Search sessions/ });
		await search.fill("maps");
		await expect(status(page)).toHaveText("1 session");
		await search.fill("");
		await expect(status(page)).toHaveText("6 sessions");
	});

	test("the same words are said again for another session", async ({
		page,
	}) => {
		await start(page, { settings: { saved: ids(radios, late) } });
		await saveOverlapping(page, locks);
		await expect(status(page)).toHaveText(
			"Saved. Overpaps with 1 saved session.",
		);
		await status(page).evaluate((region) => {
			new MutationObserver(() => {
				region.setAttribute("data-changed", "");
			}).observe(region, { childList: true, subtree: true });
		});
		await saveOverlapping(page, night);
		await expect(status(page)).toHaveAttribute("data-changed", "");
		await expect(status(page)).toHaveText(
			"Saved. Overpaps with 1 saved session.",
		);
	});

	test("is announced in the phone's details, and not again when they open", async ({
		page,
		viewport,
	}) => {
		test.skip(!isPhone({ viewport }), "the desktop details are no dialog");
		await start(page, { settings: { saved: ids(radios) } });
		await saveOverlapping(page, locks);
		await expect(status(page)).toContainText("Saved.");

		await row(page, maps).locator("[data-session]").click();
		const details = page.getByRole("dialog", { name: "Session details" });
		await expect(details).toBeVisible();
		const said = details.getByRole("status");
		await page.waitForTimeout(700);
		await expect(said).toHaveText("");
		await details.getByRole("button", { name: "Save", exact: true }).click();
		await expect(said).toHaveText("Saved. Overpaps with 2 saved sessions.");
	});

	test("in another tab moves the marks here", async ({ page, context }) => {
		const other = await context.newPage();
		await start(page);
		await start(other);

		await star(page, radios).click();
		await expect(star(other, radios)).toHaveAttribute("aria-pressed", "true");
		await saveOverlapping(other, locks);
		await expect(status(other)).toContainText("Saved.");
		await expect(status(page)).toHaveText("");
		await expectMark(page, radios, "list", HALF_OF_RADIOS);
		await expectMark(page, locks, "list", HALF_OF_LOCKS);
		await star(other, radios).click();
		await expect(mark(page, locks, "list")).toHaveCount(0);
		await expect(mark(page, radios, "list")).toHaveCount(0);
	});
});

test("the Fahrplan grid says the overpap in the block's name and description", async ({
	page,
	viewport,
}) => {
	test.skip(isPhone({ viewport }), "the phone has cards");
	await start(page, {
		search: "?view=plan",
		settings: { saved: ids(radios, locks) },
	});
	await expect(row(page, radios)).toHaveAccessibleName(/30 of 60 min overpap/);
	await expect(row(page, maps)).not.toHaveAccessibleName(/overpap/);
	await expect(
		row(page, radios).locator("[data-session]"),
	).toHaveAccessibleDescription(/30 of 60 min overpap/);
});

test("the mark and the star stay inside the narrowest blocks of the Fahrplan grid", async ({
	page,
	viewport,
}) => {
	test.skip(isPhone({ viewport }), "the phone has cards");
	const lanes = [radios, locks, maps].map((one) => ({ ...one, room: "fork" }));
	await page.setViewportSize({ width: 1080, height: 780 });
	await start(page, {
		sessions: [...lanes, after],
		search: "?view=plan",
		settings: { saved: ids(...lanes) },
	});
	const shares = ["30 of 60 min", "55 of 60 min", "All 40 min"];
	for (const [index, one] of lanes.entries()) {
		await expect(mark(page, one, "plan")).toHaveText(
			`${shares[index]} overpap`,
		);
		const [words, button, body] = await Promise.all(
			[".plan-block__overlap", ".star-button svg", ".plan-block__body"].map(
				(part) => row(page, one).locator(part).boundingBox(),
			),
		);
		if (!words || !button || !body) throw new Error("A part is not drawn.");
		for (const part of [words, button]) {
			expect(part.x).toBeGreaterThanOrEqual(body.x);
			expect(part.x + part.width).toBeLessThanOrEqual(body.x + body.width + 1);
		}
	}
});

test("the Table names the longest overpap in the tooltip when it counts several", async ({
	page,
	viewport,
}) => {
	test.skip(isPhone({ viewport }), "the phone has no table");
	await start(page, {
		search: "?view=table",
		settings: { saved: ids(radios, locks, maps) },
	});
	const against = mark(page, locks, "table").locator(".table-view__text");
	await expect(against).toHaveText("2 sessions");
	await expect(against).toHaveAttribute("title", `${maps.title} and 1 more`);
});

test("the Fahrplan lane counts saved sessions in every room, and says how many are not on screen", async ({
	page,
	viewport,
}) => {
	test.skip(isPhone({ viewport }), "the phone has cards");
	const outside = [radios, locks].map((one) => ({ ...one, room: "Tent" }));
	await start(page, {
		sessions: [...outside, maps, after],
		search: "?view=plan",
		settings: { saved: ids(...outside) },
	});
	await savedToggle(page).click();
	await expect(page.locator(".hidden-banner")).toHaveText(
		/^None of the sessions that match is in the main halls\./,
	);
	const zone = page.locator(".plan-grid__zone");
	await expect(zone).toContainText("30 min");
	await expect(zone).toContainText("2 in another room");

	await star(page, maps).click();
	await star(page, after).click();
	await expect(page.locator(".hidden-banner")).toHaveCount(0);
	await expect(zone).toContainText("55 min");
	await expect(zone).toContainText("up to 3 at once");
	await expect(zone).toContainText("2 in another room");
	await expect(mark(page, maps, "plan")).toHaveText("All 40 min overpap");
});

const detailsHeading = (page: Page): Locator =>
	page
		.getByLabel("Session details")
		.getByRole("heading", { name: "Overpaps a saved session" });

test("the details that stay beside an empty list keep the icon", async ({
	page,
	viewport,
}) => {
	test.skip(isPhone({ viewport }), "the phone's details cover the list");
	await start(page, {
		search: `?s=${radios.id}`,
		settings: { saved: ids(radios, locks) },
	});
	await page.getByRole("searchbox").first().fill("no such session");
	await expect(row(page, radios)).toHaveCount(0);
	await expect(detailsHeading(page).locator("svg")).toBeVisible();
});

test("the details show the same icon before what overpaps", async ({
	page,
}) => {
	await start(page, {
		search: `?s=${radios.id}`,
		settings: { saved: ids(radios, locks) },
	});
	const heading = detailsHeading(page);
	await expect(heading.locator("svg")).toBeVisible();
	const drawn = (scope: Locator) =>
		scope.locator("svg path").first().getAttribute("d");
	expect(await drawn(heading)).toBe(await drawn(mark(page, radios, "list")));
});
