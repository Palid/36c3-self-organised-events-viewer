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

const ONE = "Overlaps with 1 saved session";
const TWO = "Overlaps with 2 saved sessions";

const VIEWS = ["list", "table", "plan"] as const;

const isPhone = ({ viewport }: { viewport: { width: number } | null }) =>
	(viewport?.width ?? 0) < 1080;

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

const mark = (page: Page, one: WireSession): Locator =>
	row(page, one).locator(".overlap-mark");

const star = (page: Page, { title }: WireSession): Locator =>
	page
		.getByRole("main")
		.getByRole("button", { name: `Save: ${title}`, exact: true });

const savedToggle = (page: Page): Locator =>
	page.getByRole("button", { name: /^(Saved|Show saved only) \d+$/ });

const status = (page: Page): Locator =>
	page.locator(".result-status:not(dialog *)");

const notice = (page: Page): Locator => page.locator(".clash-notice");

async function expectMark(
	page: Page,
	one: WireSession,
	words: string,
	strength: "strong" | "quiet",
): Promise<void> {
	await expect(mark(page, one)).toHaveText(words);
	await expect(mark(page, one)).toHaveCSS(
		"font-weight",
		strength === "strong" ? "700" : "400",
	);
	await expect(mark(page, one).locator("svg")).toBeVisible();
}

// Condensed rows have no star, so there the details are opened and closed again.
async function toggleSaved(
	page: Page,
	one: WireSession,
	view: string,
): Promise<void> {
	if (view !== "table" || !isPhone({ viewport: page.viewportSize() })) {
		await star(page, one).click();
		return;
	}
	await row(page, one).locator("[data-session]").click();
	const details = page.getByRole("dialog", { name: "Session details" });
	await details.getByRole("button", { name: /^Saved?$/ }).click();
	await details.getByRole("button", { name: "All sessions" }).click();
	await expect(details).toBeHidden();
}

// Counted from the start of the list, which a click on a star can scroll.
const places = (page: Page) =>
	page.locator(".desktop-shell__list, .phone-shell__list").evaluate((list) =>
		[
			...list.querySelectorAll(
				"article, tr, [data-session], .star-button, .citizen",
			),
		].map((element) => {
			const { x, y, width, height } = element.getBoundingClientRect();
			return [x + list.scrollLeft, y + list.scrollTop, width, height]
				.map(Math.round)
				.join(" ");
		}),
	);

for (const view of VIEWS) {
	test.describe(`${view} view`, () => {
		const search = `?view=${view}`;

		test("marks saved sessions that overlap, and quietly the others where nothing shows the same time", async ({
			page,
		}) => {
			await start(page, {
				search,
				settings: { saved: ids(radios, locks, late, night) },
			});

			for (const one of [radios, locks, late, night]) {
				await expectMark(page, one, ONE, "strong");
			}
			if (view === "plan") await expect(mark(page, maps)).toHaveCount(0);
			else await expectMark(page, maps, TWO, "quiet");
			await expect(mark(page, after)).toHaveCount(0);
		});

		test("the marks come and go on every row with each save, and move nothing", async ({
			page,
		}) => {
			await start(page, {
				search,
				sessions: [...PROGRAMME, { ...bare, room: "modify" }],
				settings: { saved: ids(radios) },
			});
			await expect(mark(page, radios)).toHaveCount(0);
			const before = await places(page);

			await toggleSaved(page, locks, view);
			await expectMark(page, radios, ONE, "strong");
			await expectMark(page, locks, ONE, "strong");
			if (view !== "plan") {
				await expectMark(page, maps, TWO, "quiet");
				await expectMark(page, bare, TWO, "quiet");
			}
			expect(await places(page)).toEqual(before);

			await toggleSaved(page, locks, view);
			await expect(mark(page, radios)).toHaveCount(0);
			if (view === "plan") {
				await expect(mark(page, locks)).toHaveCount(0);
			} else {
				await expectMark(page, locks, ONE, "quiet");
				await expectMark(page, maps, ONE, "quiet");
			}
			expect(await places(page)).toEqual(before);
		});

		test("does not mark sessions that only touch", async ({ page }) => {
			await start(page, { search, settings: { saved: ids(locks, after) } });

			await expect(mark(page, locks)).toHaveCount(0);
			await expect(mark(page, after)).toHaveCount(0);
		});

		test("with Saved on, one sentence counts the sessions that overlap", async ({
			page,
		}) => {
			await start(page, {
				search,
				settings: { saved: ids(radios, locks, after) },
			});
			await expect(notice(page)).toHaveCount(0);

			await savedToggle(page).click();
			await expect(notice(page)).toHaveText(
				"2 of your saved sessions overlap.",
			);
			await expect(notice(page)).toBeInViewport();

			await savedToggle(page).click();
			await toggleSaved(page, radios, view);
			await savedToggle(page).click();
			await expect(row(page, after)).toBeVisible();
			await expect(notice(page)).toHaveCount(0);
		});

		test("with Saved on, the sentence counts the strong marks on screen", async ({
			page,
			viewport,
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
				search,
				sessions: [...PROGRAMME, german],
				settings: { saved: ids(radios, locks, after, german) },
			});
			await savedToggle(page).click();
			// The grid keeps the block of a session that does not match, with its mark.
			const outlined = view === "plan" && !isPhone({ viewport }) ? 1 : 0;
			const strong = page.getByRole("main").locator(".is-clash");
			await expect(strong).toHaveCount(3 + outlined);
			await expect(notice(page)).toHaveText(
				`${3 + outlined} of your saved sessions overlap.`,
			);

			await savedToggle(page).click();
			await toggleSaved(page, radios, view);
			await toggleSaved(page, locks, view);
			await savedToggle(page).click();
			await expect(strong).toHaveCount(1 + outlined);
			await expect(notice(page)).toHaveText(
				outlined
					? "2 of your saved sessions overlap."
					: "1 of your saved sessions overlaps another.",
			);
		});

		for (const theme of ["light", "dark"] as const) {
			test(`has no axe findings in the ${theme} theme`, async ({ page }) => {
				await start(page, {
					search,
					settings: { theme, saved: ids(radios, locks) },
				});
				await savedToggle(page).click();
				await expect(notice(page)).toBeVisible();
				await savedToggle(page).click();
				await expectMark(page, radios, ONE, "strong");
				const { violations } = await new AxeBuilder({ page }).analyze();
				expect(violations).toEqual([]);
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
				await expectMark(page, long, ONE, "strong");
				await expect
					.poll(() =>
						page.evaluate(
							() => document.documentElement.scrollWidth - window.innerWidth,
						),
					)
					.toBeLessThanOrEqual(0);
				const inside = await mark(page, long).evaluate((element) => {
					const icon = element.querySelector("svg")?.getBoundingClientRect();
					const own = element.closest("article, tr")?.getBoundingClientRect();
					return (
						icon && own && icon.left >= own.left && icon.right <= own.right
					);
				});
				expect(inside).toBe(true);
			}
		});
	});
}

test.describe("saving a session", () => {
	test("is announced with what it overlaps, and only then", async ({
		page,
	}) => {
		await start(page);
		await expect(status(page)).toHaveText("6 sessions");
		await star(page, radios).click();
		await star(page, locks).click();
		await expect(status(page)).toHaveText(
			"Saved. Overlaps with 1 saved session.",
		);
		await star(page, maps).click();
		await expect(status(page)).toHaveText(
			"Saved. Overlaps with 2 saved sessions.",
		);
		await star(page, maps).click();
		await expect(status(page)).toHaveText("");

		await star(page, maps).click();
		await expect(status(page)).toContainText("Saved.");
		await star(page, after).click();
		await expect(status(page)).toHaveText("");
	});

	test("says how many sessions are left when a star is removed in Saved", async ({
		page,
	}) => {
		await start(page, { settings: { saved: ids(radios) } });
		await star(page, locks).click();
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
		await star(page, locks).click();
		await expect(status(page)).toHaveText(
			"Saved. Overlaps with 1 saved session.",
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
		await star(page, locks).click();
		await expect(status(page)).toHaveText(
			"Saved. Overlaps with 1 saved session.",
		);
		await status(page).evaluate((region) => {
			new MutationObserver(() => {
				region.setAttribute("data-changed", "");
			}).observe(region, { childList: true, subtree: true });
		});
		await star(page, night).click();
		await expect(status(page)).toHaveAttribute("data-changed", "");
		await expect(status(page)).toHaveText(
			"Saved. Overlaps with 1 saved session.",
		);
	});

	test("is announced in the phone's details, and not again when they open", async ({
		page,
		viewport,
	}) => {
		test.skip(!isPhone({ viewport }), "the desktop details are no dialog");
		await start(page, { settings: { saved: ids(radios) } });
		await star(page, locks).click();
		await expect(status(page)).toContainText("Saved.");

		await row(page, maps).locator("[data-session]").click();
		const details = page.getByRole("dialog", { name: "Session details" });
		await expect(details).toBeVisible();
		const said = details.getByRole("status");
		await page.waitForTimeout(700);
		await expect(said).toHaveText("");
		await details.getByRole("button", { name: "Save", exact: true }).click();
		await expect(said).toHaveText("Saved. Overlaps with 2 saved sessions.");
	});

	test("in another tab moves the marks here", async ({ page, context }) => {
		const other = await context.newPage();
		await start(page);
		await start(other);

		await star(page, radios).click();
		await expectMark(other, locks, ONE, "quiet");
		await star(other, locks).click();
		await expect(status(other)).toContainText("Saved.");
		await expect(status(page)).toHaveText("");
		await expectMark(page, radios, ONE, "strong");
		await expectMark(page, locks, ONE, "strong");
		await star(other, radios).click();
		await expect(mark(page, locks)).toHaveCount(0);
		await expectMark(page, radios, ONE, "quiet");
	});
});

test("the Fahrplan grid says the overlap in the block's name and its tooltip", async ({
	page,
	viewport,
}) => {
	test.skip(isPhone({ viewport }), "the phone has cards");
	await start(page, {
		search: "?view=plan",
		settings: { saved: ids(radios, locks) },
	});
	await expect(row(page, radios)).toHaveAccessibleName(new RegExp(ONE));
	await expect(row(page, maps)).not.toHaveAccessibleName(/Overlaps/);
	await expect(row(page, radios).locator("[data-session]")).toHaveAttribute(
		"title",
		`${radios.title}\n${ONE}`,
	);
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
	for (const one of lanes) {
		await expect(mark(page, one)).toHaveText(TWO);
		const [icon, button, body] = await Promise.all(
			[".overlap-mark svg", ".star-button svg", ".plan-block__body"].map(
				(part) => row(page, one).locator(part).boundingBox(),
			),
		);
		if (!icon || !button || !body) throw new Error("A part is not drawn.");
		expect(icon.x).toBeGreaterThanOrEqual(body.x);
		expect(button.x).toBeGreaterThanOrEqual(icon.x + icon.width - 1);
		expect(button.x + button.width).toBeLessThanOrEqual(body.x + body.width);
	}
});

test("the Table without titles marks the first cell", async ({
	page,
	viewport,
}) => {
	test.skip(isPhone({ viewport }), "the phone always shows titles");
	await start(page, {
		search: "?view=table",
		settings: {
			saved: ids(radios, locks),
			fields: { show: ["date", "room"], search: ["title"], filter: [] },
		},
	});
	await expect(page.getByRole("columnheader", { name: "Title" })).toHaveCount(
		0,
	);
	await expectMark(page, radios, ONE, "strong");
	await expect(row(page, radios).locator("td").first()).toContainText(
		`13:00${ONE}`,
	);
});

test("the List writes the whole sentence only on saved sessions, and has it in the tooltip of the others", async ({
	page,
	viewport,
}) => {
	test.skip(isPhone({ viewport }), "the phone has only the short form");
	await start(page, { settings: { saved: ids(radios, locks) } });
	const rest = (one: WireSession) =>
		mark(page, one)
			.locator(".overlap-mark__rest")
			.evaluate((element) => element.getBoundingClientRect().width);
	expect(await rest(radios)).toBeGreaterThan(50);
	expect(await rest(maps)).toBeLessThanOrEqual(1);
	const button = row(page, maps).locator("[data-session]");
	await expect(button).toHaveAttribute("title", TWO);
	await expect(button).toHaveAccessibleDescription(TWO);
	await expect(row(page, after).locator("[data-session]")).not.toHaveAttribute(
		"title",
	);
});

test("the Table has the whole sentence in the row's tooltip, and says it once", async ({
	page,
	viewport,
}) => {
	test.skip(isPhone({ viewport }), "the phone has no table");
	await start(page, {
		search: "?view=table",
		settings: { saved: ids(radios, locks) },
	});
	for (const [one, words] of [
		[radios, ONE],
		[maps, TWO],
	] as const) {
		const button = row(page, one).locator("[data-session]");
		await expect(button).toHaveAttribute("title", words);
		await expect(button).toHaveAccessibleName(`Details: ${one.title}`);
		await expect(row(page, one)).toHaveAccessibleName(
			new RegExp(`^(?!.*${words}.*${words}).*${words}`),
		);
	}
	await expect(row(page, after).locator("[data-session]")).not.toHaveAttribute(
		"title",
	);
});

test("the Fahrplan grid counts only its own blocks, also when they overlap a session in another room", async ({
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
	await expect(notice(page)).toHaveCount(0);
	await star(page, maps).click();
	await star(page, after).click();
	await expect(page.locator(".hidden-banner")).toHaveCount(0);
	await expect(notice(page)).toHaveText(
		"1 of your saved sessions overlaps another.",
	);
});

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
	await expect(
		page
			.getByLabel("Session details")
			.getByRole("heading", { name: "Overlaps with what you saved" })
			.locator("svg"),
	).toBeVisible();
});

test("the details show the same icon before what overlaps", async ({
	page,
}) => {
	await start(page, {
		search: `?s=${radios.id}`,
		settings: { saved: ids(radios, locks) },
	});
	const heading = page
		.getByLabel("Session details")
		.getByRole("heading", { name: "Overlaps with what you saved" });
	await expect(heading.locator("svg")).toBeVisible();
	const drawn = (scope: Locator) => scope.locator("svg path").getAttribute("d");
	expect(await drawn(heading)).toBe(await drawn(mark(page, radios)));
});
