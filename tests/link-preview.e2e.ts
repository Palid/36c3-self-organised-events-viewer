import { expect, fixClock, mockSessions, NOON, test } from "./support/app";

const SITE = "https://ccc-sessions.vercel.app/";
const IMAGE = `${SITE}preview.png`;
const TITLE = "40C3 Sessions: every session of the congress";
const DESCRIPTION =
	"All sessions of the 40th Chaos Communication Congress: official, assembly and self-organized. See what is on now, search, filter and save sessions.";
const IMAGE_TEXT =
	"The 40C3 Sessions app on Day 1: the logo, the four days and three example sessions under “On now”, each with the colour and face of its type.";
const SIZE_LIMIT = 300_000;

const TAGS = {
	canonical: SITE,
	"og:type": "website",
	"og:site_name": "40C3 Sessions",
	"og:title": TITLE,
	"og:description": DESCRIPTION,
	"og:url": SITE,
	"og:image": IMAGE,
	"og:image:type": "image/png",
	"og:image:width": "1200",
	"og:image:height": "630",
	"og:image:alt": IMAGE_TEXT,
	"og:locale": "en_GB",
	"twitter:card": "summary_large_image",
	"twitter:title": TITLE,
	"twitter:description": DESCRIPTION,
	"twitter:image": IMAGE,
	"twitter:image:alt": IMAGE_TEXT,
};

test("the page describes itself to link previews without asking another host", async ({
	page,
	baseURL,
}) => {
	const foreign: string[] = [];
	page.on("request", (request) => {
		const url = request.url();
		if (!url.startsWith(`${baseURL}/`)) foreign.push(url);
	});
	await fixClock(page, NOON);
	await mockSessions(page, {});
	await page.goto("/", { waitUntil: "networkidle" });

	const tags = await page
		.locator(
			'link[rel="canonical"], meta[property^="og:"], meta[name^="twitter:"]',
		)
		.evaluateAll((elements) =>
			elements.map((element) => [
				element.getAttribute("property") ??
					element.getAttribute("name") ??
					element.getAttribute("rel"),
				element.getAttribute("content") ?? element.getAttribute("href"),
			]),
		);
	expect(tags.toSorted()).toEqual(Object.entries(TAGS).toSorted());
	await expect(page.locator('meta[name="description"]')).toHaveCount(1);
	expect(foreign).toEqual([]);
});

test("the preview image has the promised type and size", async ({
	page,
	request,
}) => {
	const { pathname } = new URL(IMAGE);
	const response = await request.get(pathname);
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toBe("image/png");
	expect((await response.body()).length).toBeLessThan(SIZE_LIMIT);

	await mockSessions(page, {});
	await page.goto("/");
	const size = await page.evaluate(async (src) => {
		const image = new Image();
		image.src = src;
		await image.decode();
		return [image.naturalWidth, image.naturalHeight];
	}, pathname);
	expect(size).toEqual([1200, 630]);
});

test("the preview image is not stored for offline use", async ({ request }) => {
	const worker = await (await request.get("/sw.js")).text();
	expect(worker).toContain("/icons/icon-512.png");
	expect(worker).not.toContain("preview.png");
});
