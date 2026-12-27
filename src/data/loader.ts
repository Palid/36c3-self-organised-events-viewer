import { batch } from "@preact/signals";
import type { DataProblem, Payload } from "../core/types";
import { isPayload, reviveSchedule } from "../core/wire";
import { dataStatus, schedule } from "../state/store";
import { readLastGood, writeLastGood } from "./last-good";

const REFRESH_EVERY = 5 * 60_000;
const RETRY_ON_RETURN_AFTER = 60_000;
const OLD_AFTER = 10 * 60_000;
const SECOND_CHECK_AFTER = 5_000;
const RELOAD_AT_MOST_EVERY = 10 * 60_000;
const RELOAD_KEY = "sessions-reload-at";

interface Answer {
	body: string;
	payload: Payload;
	etag: string;
	dataAt: Date;
}

let appliedEtag: string | null = null;
let lastAttempt = 0;
let running: Promise<void> | null = null;

const isOld = (dataAt: Date): boolean =>
	Date.now() - dataAt.getTime() > OLD_AFTER;

function generatedAt(headers: Headers): Date {
	const date = new Date(headers.get("x-generated-at") ?? Number.NaN);
	return Number.isNaN(date.getTime()) ? new Date() : date;
}

async function fetchSessions(): Promise<Answer | DataProblem> {
	let response: Response;
	let body: string;
	try {
		response = await fetch("/api/sessions", { cache: "no-cache" });
		// The connection can also drop here, halfway through the body.
		body = await response.text();
	} catch {
		return "offline";
	}
	const { headers } = response;
	if (response.status === 429 || headers.has("x-vercel-mitigated")) {
		return "challenged";
	}
	if (!response.ok) return "failed";

	let payload: unknown;
	try {
		payload = JSON.parse(body);
	} catch {
		// The function only sends JSON, so another body is the firewall's page.
		return "challenged";
	}
	if (!isPayload(payload)) return "invalid";
	return {
		body,
		payload,
		etag: headers.get("etag") ?? "",
		dataAt: generatedAt(headers),
	};
}

async function check(): Promise<DataProblem | "old" | null> {
	const answer = await fetchSessions();
	if (typeof answer === "string") return answer;

	const { body, payload, etag, dataAt } = answer;
	batch(() => {
		if (etag === "" || etag !== appliedEtag) {
			schedule.value = reviveSchedule(payload);
			appliedEtag = etag;
			// Not awaited: slow storage must not hold up the next refresh.
			writeLastGood(body, etag, dataAt);
		}
		dataStatus.value = { ...dataStatus.value, phase: "ready", dataAt };
	});
	return isOld(dataAt) ? "old" : null;
}

async function refresh(): Promise<void> {
	lastAttempt = Date.now();
	let result = await check();
	if (result === "old") {
		// The CDN answers with its old copy first and fetches a new one meanwhile.
		await new Promise((resolve) => setTimeout(resolve, SECOND_CHECK_AFTER));
		result = await check();
	}
	dataStatus.value = {
		...dataStatus.value,
		phase: schedule.value === null ? "failed" : "ready",
		problem: result === "old" ? "failed" : result,
	};
}

export function refreshData(): Promise<void> {
	running ??= refresh().finally(() => {
		running = null;
	});
	return running;
}

function mayReload(): boolean {
	try {
		const last = Number(sessionStorage.getItem(RELOAD_KEY));
		if (Date.now() - last < RELOAD_AT_MOST_EVERY) return false;
		sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
	} catch {
		// Without a record of the last reload, reloading could go on forever.
		return false;
	}
	return true;
}

function onVisibilityChange(): void {
	if (document.visibilityState !== "visible") return;
	const { problem, dataAt } = dataStatus.value;
	const needsReload =
		problem === "challenged" && (dataAt === null || isOld(dataAt));
	if (needsReload && mayReload()) {
		location.reload();
	} else if (Date.now() - lastAttempt > RETRY_ON_RETURN_AFTER) {
		refreshData();
	}
}

async function start(): Promise<void> {
	const copy = await readLastGood();
	if (copy !== null) {
		batch(() => {
			schedule.value = reviveSchedule(copy.payload);
			dataStatus.value = {
				phase: "ready",
				dataAt: copy.dataAt,
				problem: null,
			};
		});
		appliedEtag = copy.etag;
	}
	refreshData();
	setInterval(() => {
		if (document.visibilityState === "visible") refreshData();
	}, REFRESH_EVERY);
	document.addEventListener("visibilitychange", onVisibilityChange);
	window.addEventListener("online", () => refreshData());
}

export function startData(): void {
	start();
}

export function retryData(): void {
	if (dataStatus.value.problem === "challenged") location.reload();
	else refreshData();
}
