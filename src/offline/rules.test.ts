import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import {
	handling,
	isComplete,
	isStored,
	networkFirst,
	oldStores,
	storeName,
} from "./rules";

const ORIGIN = "https://sessions.example";
const FILES = ["/index.html", "/assets/index-1a2b.js", "/icons/icon-192.png"];

beforeEach(() => {
	jest.useFakeTimers();
});

afterEach(() => {
	jest.useRealTimers();
});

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
		"/sessions-snapshot.json",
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

test.each([
	"/",
	"/index.html",
	"/?view=table&s=1",
	"/old/api/page",
	"/sessions-snapshot.json/x",
	"/sessions-snapshotXjson",
])("opening %s is a visit to the page", (path) => {
	expect(handle(path, "navigate")).toBe("page");
});

test.each([
	"/api/sessions",
	"/assets/index-1a2b.js",
	"/sessions-snapshot.json",
])("opening %s is left to the browser", (path) => {
	expect(handle(path, "navigate")).toBe("browser");
});

test("files of this release come from the store", () => {
	expect(handle("/assets/index-1a2b.js", "cors")).toBe("file");
	expect(handle("/icons/icon-192.png")).toBe("file");
});

test("other requests are left to the browser", () => {
	expect(handle("/api/sessions", "cors")).toBe("browser");
	expect(handle("/sessions-snapshot.json", "cors")).toBe("browser");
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

test("the stored page is complete only with every file of the release", () => {
	expect(isComplete([...FILES, "/extra"], FILES)).toBe(true);
	expect(isComplete(FILES.slice(1), FILES)).toBe(false);
	expect(isComplete([], FILES)).toBe(false);
});

const copy = (text: string | undefined) => jest.fn(async () => text);

async function settle(): Promise<void> {
	for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

function visit(onFailure?: string, onHang?: string) {
	const { promise, resolve, reject } = Promise.withResolvers<string>();
	const copyOnHang = copy(onHang);
	const shown = jest.fn();
	const failed = jest.fn();
	networkFirst(promise, copy(onFailure), copyOnHang).then(shown, failed);
	return { answer: resolve, fail: reject, copyOnHang, shown, failed };
}

test("an answer within 4 seconds is shown and stops the timer", async () => {
	const { answer, copyOnHang, shown } = visit("stored", "stored");
	jest.advanceTimersByTime(3_999);
	await settle();
	expect(shown).not.toHaveBeenCalled();
	answer("network");
	await settle();
	expect(shown).toHaveBeenCalledWith("network");
	jest.advanceTimersByTime(60_000);
	expect(copyOnHang).not.toHaveBeenCalled();
});

test("the stored page is shown after 4 seconds without an answer", async () => {
	const { shown } = visit(undefined, "stored");
	jest.advanceTimersByTime(4_000);
	await settle();
	expect(shown).toHaveBeenCalledWith("stored");
});

test("a late answer or failure changes nothing", async () => {
	for (const late of ["answer", "fail"] as const) {
		const visitor = visit(undefined, "stored");
		jest.advanceTimersByTime(4_000);
		await settle();
		visitor[late]("late");
		await settle();
		expect(visitor.shown.mock.calls).toEqual([["stored"]]);
		expect(visitor.failed).not.toHaveBeenCalled();
	}
});

test("without a stored page a hanging visit waits for the network", async () => {
	const { answer, shown, failed } = visit();
	jest.advanceTimersByTime(60_000);
	await settle();
	expect(shown).not.toHaveBeenCalled();
	expect(failed).not.toHaveBeenCalled();
	answer("network");
	await settle();
	expect(shown).toHaveBeenCalledWith("network");
});

test("a failed visit shows the stored page at once and stops the timer", async () => {
	const { fail, copyOnHang, shown } = visit("stored");
	fail("offline");
	await settle();
	expect(shown).toHaveBeenCalledWith("stored");
	jest.advanceTimersByTime(60_000);
	expect(copyOnHang).not.toHaveBeenCalled();
});

test("a failed visit without a stored page fails with the network's reason", async () => {
	const { fail, failed } = visit();
	fail("offline");
	await settle();
	expect(failed).toHaveBeenCalledWith("offline");
});
