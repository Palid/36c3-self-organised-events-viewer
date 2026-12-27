import type { Schedule } from "../core/types";
import { isPayload, reviveSchedule } from "../core/wire";

const CACHE = "sessions-data-v1";
const KEY = "/api/sessions";
const CONFIRMED_KEY = "/api/sessions/confirmed-at";
const SNAPSHOT_MARK = "x-snapshot";
const READ_WITHIN = 2_000;

let written = Promise.resolve();

async function putCopy(
	body: string,
	etag: string,
	dataAt: Date,
	mark: Record<string, string> = {},
): Promise<void> {
	try {
		const cache = await caches.open(CACHE);
		await cache.put(
			KEY,
			new Response(body, {
				headers: { etag, "x-generated-at": dataAt.toISOString(), ...mark },
			}),
		);
	} catch {
		// Private windows and full devices refuse storage; the app works without the copy.
	}
}

// One after the other, so that a slow write never lands on top of newer sessions.
export function writeLastGood(
	body: string,
	etag: string,
	dataAt: Date,
): Promise<void> {
	written = written.then(() => putCopy(body, etag, dataAt));
	return written;
}

function writeWhileShown(
	{ body, etag, dataAt, fromSnapshot }: Copy,
	isShown: () => boolean,
): Promise<void> {
	const mark = fromSnapshot ? { [SNAPSHOT_MARK]: "1" } : undefined;
	written = written.then(() =>
		isShown() ? putCopy(body, etag, dataAt, mark) : undefined,
	);
	return written;
}

export async function writeLateCopy(
	copy: Copy,
	isShown: () => boolean,
): Promise<void> {
	// Another tab can have stored newer sessions while this copy was being read.
	const writeUnlessNewer = async (stored: Copy | null) => {
		if (stored?.fromSnapshot === false && stored.dataAt > copy.dataAt) return;
		await writeWhileShown(copy, isShown);
	};
	await written;
	const stored = await readLastGood(writeUnlessNewer);
	if (stored !== undefined) await writeUnlessNewer(stored);
}

export async function writeSnapshot(
	snapshot: Copy,
	isShown: () => boolean,
	onLateAnswer: (copy: Copy) => void,
): Promise<void> {
	await written;
	// Another tab can have stored an answer while this one drew the snapshot.
	const stored = await readLastGood((late) => {
		if (late?.fromSnapshot === false) onLateAnswer(late);
		else writeWhileShown(snapshot, isShown);
	});
	if (stored === undefined || stored?.fromSnapshot === false) return;
	await writeWhileShown(snapshot, isShown);
}

// An entry of its own, so that unchanged data does not mean writing megabytes again.
export async function confirmLastGood(
	etag: string,
	dataAt: Date,
): Promise<void> {
	try {
		const cache = await caches.open(CACHE);
		await cache.put(
			CONFIRMED_KEY,
			new Response(null, {
				headers: { etag, "x-generated-at": dataAt.toISOString() },
			}),
		);
	} catch {
		// The copy then keeps the time it was written with.
	}
}

export interface Copy {
	body: string;
	schedule: Schedule;
	etag: string;
	dataAt: Date;
	fromSnapshot: boolean;
}

const timeOf = ({ headers }: Response): number =>
	Date.parse(String(headers.get("x-generated-at")));

async function readCopy(response: Response): Promise<Copy | null> {
	const etag = response.headers.get("etag");
	const time = timeOf(response);
	const body = await response.text();
	const payload: unknown = JSON.parse(body);
	if (etag === null || Number.isNaN(time) || !isPayload(payload)) return null;
	return {
		body,
		schedule: reviveSchedule(payload),
		etag,
		dataAt: new Date(time),
		fromSnapshot: response.headers.get(SNAPSHOT_MARK) === "1",
	};
}

async function findCopy(limit: AbortSignal): Promise<Copy | null> {
	try {
		const cache = await caches.open(CACHE);
		const response = await cache.match(KEY);
		if (response === undefined) return null;
		const copy = await readCopy(response).catch(() => null);
		if (copy === null) {
			// Another copy can have been stored since a slow reading began.
			if (!limit.aborted) await cache.delete(KEY);
			return null;
		}
		const confirmed = await cache.match(CONFIRMED_KEY).catch(() => undefined);
		// Another etag means that newer data was confirmed but could not be stored.
		const confirmedAt =
			(confirmed?.headers.get("etag") === copy.etag && timeOf(confirmed)) || 0;
		if (copy.fromSnapshot && confirmedAt > 0) {
			// The function has sent the same sessions, and only its time fits the device's clock.
			return { ...copy, dataAt: new Date(confirmedAt), fromSnapshot: false };
		}
		return {
			...copy,
			dataAt: new Date(Math.max(copy.dataAt.getTime(), confirmedAt)),
		};
	} catch {
		return null;
	}
}

// Storage can hang without an error; the app then goes on without knowing what is stored, and gets the result later if the reading still ends.
export function readLastGood(
	onLate?: (copy: Copy | null) => void,
): Promise<Copy | null | undefined> {
	return new Promise((resolve) => {
		const limit = new AbortController();
		const timer = setTimeout(() => {
			limit.abort();
			resolve(undefined);
		}, READ_WITHIN);
		findCopy(limit.signal).then((copy) => {
			clearTimeout(timer);
			if (limit.signal.aborted) onLate?.(copy);
			resolve(copy);
		});
	});
}
