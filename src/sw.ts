import {
	handling,
	isComplete,
	networkFirst,
	oldStores,
	storeName,
} from "./offline/rules";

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
	await self.registration.navigationPreload?.enable();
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

async function storedWhenComplete(): Promise<Response | undefined> {
	try {
		const requests = await (await caches.open(STORE)).keys();
		const paths = requests.map(({ url }) => new URL(url).pathname);
		return isComplete(paths, Object.keys(FILES)) ? stored(PAGE) : undefined;
	} catch {
		return undefined;
	}
}

async function network(event: FetchEvent): Promise<Response> {
	// The browser drops a preload that still hangs once the stored page is served. A plain fetch would stay open and hold back the next visit to the same address.
	return (await event.preloadResponse) ?? fetch(event.request);
}

function page(event: FetchEvent): Promise<Response> {
	return networkFirst(network(event), () => stored(PAGE), storedWhenComplete);
}

async function file(request: Request): Promise<Response> {
	return (await stored(new URL(request.url).pathname)) ?? fetch(request);
}

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));
self.addEventListener("fetch", (event) => {
	const { request } = event;
	const how = handling(request, self.location.origin, Object.keys(FILES));
	if (how === "page") event.respondWith(page(event));
	else if (how === "file") event.respondWith(file(request));
});
