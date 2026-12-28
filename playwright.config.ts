import { defineConfig } from "@playwright/test";
import {
	DEBUG_PORT,
	DEBUG_URL,
	PREVIEW_PORT,
	PREVIEW_URL,
} from "./tests/support/servers";

const phone = {
	viewport: { width: 390, height: 844 },
	deviceScaleFactor: 2,
	hasTouch: true,
};

// This suite asks the public schedule feed, so only test:feed runs it.
const ignored = process.env.E2E_FEED ? [] : ["**/real-feed.e2e.ts"];

export default defineConfig({
	testDir: "tests",
	testMatch: "**/*.e2e.ts",
	testIgnore: ignored,
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	workers: 2,
	reporter: "list",
	use: {
		baseURL: PREVIEW_URL,
		serviceWorkers: "block",
		timezoneId: "Europe/Berlin",
		trace: "retain-on-failure",
	},
	projects: [
		{
			name: "desktop",
			testIgnore: [...ignored, "**/phone.e2e.ts"],
			use: { viewport: { width: 1440, height: 1000 } },
		},
		{
			name: "laptop",
			testIgnore: [...ignored, "**/phone.e2e.ts"],
			use: { viewport: { width: 1200, height: 780 } },
		},
		{ name: "phone", use: phone },
		{
			name: "phone-webkit",
			testMatch: ["**/phone.e2e.ts", "**/smoke.e2e.ts"],
			use: { ...phone, browserName: "webkit" },
		},
	],
	// --no-orphans misses a parent that ended before the server started, so the shell checks for it after the build.
	webServer: [
		{
			command: `bun run --silent build && kill -0 $PPID && exec bun --no-orphans scripts/preview.ts --port ${PREVIEW_PORT}`,
			url: PREVIEW_URL,
		},
		{
			command: `bun run --silent build:debug && kill -0 $PPID && exec bun --no-orphans scripts/preview.ts --dir dist-debug --port ${DEBUG_PORT}`,
			url: DEBUG_URL,
		},
	],
});
