import { expect, test } from "bun:test";
import { handling, isStored, oldStores, storeName } from "./rules";

const ORIGIN = "https://sessions.example";
const FILES = ["/index.html", "/assets/index-1a2b.js", "/icons/icon-192.png"];

const handle = (
	path: string,
	mode: RequestMode = "no-cors",
	method = "GET",
	origin = ORIGIN,
) => handling({ method, mode, url: origin + path }, ORIGIN, FILES);

test("the page, its assets and the icons are stored", () => {
	const files = [
		"/index.html",
		"/assets/index-1a2b.js",
		"/assets/manifest-1a2b.webmanifest",
		"/icons/icon-192.png",
	];
	expect(files.filter(isStored)).toEqual(files);
});

test("files the page does not load and look-alike paths are not stored", () => {
	const files = [
		"/sw.js",
		"/favicon.ico",
		"/manifest.webmanifest",
		"/licenses/LICENSE.txt",
		"/old/index.html",
		"/index.html.map",
		"/api/assets/index.js",
	];
	expect(files.filter(isStored)).toEqual([]);
});

test("only stores of earlier releases are removed", () => {
	const current = storeName("new");
	expect(
		oldStores(
			[storeName("old"), "sessions-data-v1", current, storeName("older")],
			current,
		),
	).toEqual([storeName("old"), storeName("older")]);
});

test.each(["/", "/index.html", "/?view=table&s=1", "/old/api/page"])(
	"opening %s is a visit to the page",
	(path) => {
		expect(handle(path, "navigate")).toBe("page");
	},
);

test.each(["/api/sessions", "/assets/index-1a2b.js"])(
	"opening %s is left to the browser",
	(path) => {
		expect(handle(path, "navigate")).toBe("browser");
	},
);

test("files of this release come from the store", () => {
	expect(handle("/assets/index-1a2b.js", "cors")).toBe("file");
	expect(handle("/icons/icon-192.png")).toBe("file");
});

test("other requests are left to the browser", () => {
	expect(handle("/api/sessions", "cors")).toBe("browser");
	expect(handle("/assets/index-0000.js")).toBe("browser");
	expect(handle("/assets/index-1a2b.js?v=2")).toBe("browser");
	expect(handle("/", "navigate", "POST")).toBe("browser");
	expect(handle("/assets/index-1a2b.js", "cors", "HEAD")).toBe("browser");
	expect(
		handle("/assets/index-1a2b.js", "cors", "GET", "https://other.example"),
	).toBe("browser");
	expect(handle("/", "navigate", "GET", "https://other.example")).toBe(
		"browser",
	);
});
