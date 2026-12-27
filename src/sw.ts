import { handling, oldStores, storeName } from "./offline/rules";

declare const self: ServiceWorkerGlobalScope;
// scripts/build.ts fills in both: the path of each stored file with its hash, and a hash of that list.
declare const OFFLINE_FILES: Record<string, string>;
declare const OFFLINE_VERSION: string;

const PAGE = "/index.html";
const FILES = OFFLINE_FILES;
const STORE = storeName(OFFLINE_VERSION);

async function install(): Promise<void> {
	const store = await caches.open(STORE);
	// The hashes refuse a page of another release, a firewall page and index.html sent in place of a missing file, whatever their status.
	await store.addAll(
		Object.entries(FILES).map(
			([path, integrity]) =>
				new Request(path, { cache: "no-cache", integrity, redirect: "error" }),
		),
	);
	await self.skipWaiting();
}

async function activate(): Promise<void> {
	const old = oldStores(await caches.keys(), STORE);
	await Promise.all(old.map((name) => caches.delete(name)));
	await self.clients.claim();
}

async function stored(path: string): Promise<Response | undefined> {
	try {
		return await caches.match(path, { cacheName: STORE });
	} catch {
		// Broken storage must not keep the page from loading over the network.
		return undefined;
	}
}

async function page(request: Request): Promise<Response> {
	try {
		return await fetch(request);
	} catch (error) {
		const copy = await stored(PAGE);
		if (copy === undefined) throw error;
		return copy;
	}
}

async function file(request: Request): Promise<Response> {
	return (await stored(new URL(request.url).pathname)) ?? fetch(request);
}

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));
self.addEventListener("fetch", (event) => {
	const { request } = event;
	const how = handling(request, self.location.origin, Object.keys(FILES));
	if (how === "page") event.respondWith(page(request));
	else if (how === "file") event.respondWith(file(request));
});
