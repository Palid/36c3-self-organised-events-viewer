import { join } from "node:path";
import { chromium } from "@playwright/test";
import type { Payload, SessionType, WireSession } from "../src/core/types";
import { serveLikeHost } from "./preview";

const root = join(import.meta.dir, "..");
const dir = join(root, "dist");
const out = join(root, "public/preview.png");

// The app is drawn at 640 by 336 pixels and enlarged, so that its text stays readable when a chat shows the picture small.
const WIDTH = 640;
const HEIGHT = 336;
const SCALE = 1200 / WIDTH;

// Some apps cut 15 pixels off the top and the bottom, so the last filter and the last session end above that.
const COMPOSITION = `
	.desktop-shell.is-details-open {
		width: ${WIDTH}px;
		grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
	}
	.desktop-shell > .details-pane,
	.toolbar,
	.view-bar,
	.filter-language,
	.list-view__languages,
	.list-view__hub { display: none; }
	.sidebar .day-buttons { margin-top: 18px; }
	.list-view__heading { padding-top: 16px; }
	.list-view__row { padding-block: 18px 17px; grid-template-columns: 36px minmax(0, 1fr) 44px; }
`;

// Made-up sessions: the picture must not advertise a real one.
const session = (
	title: string,
	room: string,
	type: SessionType,
	start: string,
	minutes: number,
): WireSession => ({
	id: title,
	title,
	start: `2026-12-27T${start}:00+01:00`,
	minutes,
	day: 1,
	room,
	type,
	languages: ["en"],
	speakers: [],
	recorded: null,
	interpretations: [],
	format: "Workshop",
	url: "",
});

const payload: Payload = {
	version: 1,
	days: [27, 28, 29, 30].map((date, i) => ({
		index: i + 1,
		date: `2026-12-${date}`,
		start: `2026-12-${date}T06:00:00+01:00`,
		end: `2026-12-${date + 1}T06:00:00+01:00`,
	})),
	tracks: [],
	skipped: [],
	sessions: [
		session("Solder a tiny robot", "Robot Corner", "assembly", "11:45", 90),
		session("Swap your stickers", "Workshop Room", "sos", "12:00", 60),
		session("How clouds get names", "Big Hall", "official", "11:35", 60),
	],
};

const server = serveLikeHost({
	dir,
	port: 0,
	page: () => new Response(Bun.file(join(dir, "index.html"))),
	development: false,
});
try {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({
			viewport: { width: 1080, height: 640 },
			deviceScaleFactor: SCALE,
			colorScheme: "light",
			locale: "en-GB",
			serviceWorkers: "block",
			bypassCSP: true,
		});
		await page.clock.setFixedTime("2026-12-27T12:05:00+01:00");
		await page.route("**/api/sessions", (route) =>
			route.fulfill({ json: payload }),
		);
		await page.goto(server.url.href);
		await page.locator("[data-session]").first().waitFor();
		await page.screenshot({
			path: out,
			clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT },
			style: COMPOSITION,
		});
	} finally {
		await browser.close();
	}
} finally {
	await server.stop(true);
}
console.log(`${out}: ${Bun.file(out).size} bytes`);
