import { parseArgs } from "node:util";
import { chromium, type Page } from "@playwright/test";

type Role = Parameters<Page["getByRole"]>[0];

const { values } = parseArgs({
	options: {
		url: { type: "string" },
		out: { type: "string" },
		viewport: { type: "string", default: "1440x1000" },
		scale: { type: "string", default: "1" },
		touch: { type: "boolean", default: false },
		click: { type: "string", multiple: true, default: [] },
		full: { type: "boolean", default: false },
	},
});
const size = /^(\d+)x(\d+)$/.exec(values.viewport);
const clicks = values.click.map((control) => /^(\w+):(.+)$/.exec(control));
if (!values.url || !values.out || !size || clicks.includes(null)) {
	throw new Error(
		'Usage: bun run shot -- --url <address> --out <file.png> [--viewport 1440x1000] [--scale 2] [--touch] [--click "<role>:<name>"]… [--full]',
	);
}

const browser = await chromium.launch();
try {
	const page = await browser.newPage({
		viewport: { width: Number(size[1]), height: Number(size[2]) },
		deviceScaleFactor: Number(values.scale),
		hasTouch: values.touch,
	});
	await page.goto(values.url, { waitUntil: "networkidle" });
	for (const click of clicks) {
		await page
			.getByRole(click?.[1] as Role, { name: click?.[2] ?? "", exact: true })
			.click();
	}
	await page.screenshot({ path: values.out, fullPage: values.full });
} finally {
	await browser.close();
}
