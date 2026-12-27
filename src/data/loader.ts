import { batch } from "@preact/signals";
import type { DataProblem, Schedule } from "../core/types";
import { isPayload, reviveSchedule } from "../core/wire";
import { dataStatus, schedule } from "../state/store";
import { confirmLastGood, readLastGood, writeLastGood } from "./last-good";

const REFRESH_EVERY = 5 * 60_000;
const RETRY_ON_RETURN_AFTER = 60_000;
const GIVE_UP_AFTER = 30_000;
const OLD_AFTER = 10 * 60_000;
const SECOND_CHECK_AFTER = 5_000;
const RELOAD_AT_MOST_EVERY = 10 * 60_000;
const RELOAD_KEY = "sessions-reload-at";

interface Answer {
	body: string;
	schedule: Schedule;
	etag: string;
	dataAt: Date;
	answeredAt: number;
}

let appliedEtag: string | null = null;
let lastAttempt = 0;
// The device clock can be wrong, so ages are measured with the server's.
let deviceAhead = 0;
let running: Promise<void> | null = null;

const isOld = (dataAt: Date | null, at: number): boolean =>
	at - Number(dataAt) > OLD_AFTER;

function timeFrom(headers: Headers, name: string, fallback: number): number {
	const time = Date.parse(String(headers.get(name)));
	return Number.isNaN(time) ? fallback : time;
}

async function readBody(
	response: Response,
	onPiece: () => void,
): Promise<string> {
	const reader = response.body?.getReader();
	const pieces: Uint8Array<ArrayBuffer>[] = [];
	while (reader) {
		const { done, value } = await reader.read();
		if (done) break;
		onPiece();
		pieces.push(value);
	}
	return new Blob(pieces).text();
}

async function fetchSessions(): Promise<Answer | DataProblem> {
	const limit = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const waitForData = () => {
		clearTimeout(timer);
		timer = setTimeout(() => limit.abort(), GIVE_UP_AFTER);
	};
	waitForData();
	let response: Response;
	let answeredAt: number;
	let body: string;
	try {
		response = await fetch("/api/sessions", {
			cache: "no-cache",
			signal: limit.signal,
		});
		waitForData();
		answeredAt = timeFrom(response.headers, "date", Date.now());
		deviceAhead = Date.now() - answeredAt;
		// The connection can also drop here, halfway through the body.
		body = await readBody(response, waitForData);
	} catch {
		return limit.signal.aborted ? "failed" : "offline";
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
	try {
		return {
			body,
			schedule: reviveSchedule(payload),
			etag: headers.get("etag") ?? "",
			dataAt: new Date(timeFrom(headers, "x-generated-at", answeredAt)),
			answeredAt,
		};
	} catch {
		return "invalid";
	}
}

function apply(answer: Answer): void {
	const { body, etag, dataAt } = answer;
	// Another location of the CDN can still hold an older copy than the one shown.
	if (dataAt.getTime() < Number(dataStatus.value.dataAt)) return;
	batch(() => {
		if (etag === "" || etag !== appliedEtag) {
			schedule.value = answer.schedule;
			appliedEtag = etag;
			// Not awaited: slow storage must not hold up the next refresh.
			writeLastGood(body, etag, dataAt);
		}
		dataStatus.value = { ...dataStatus.value, phase: "ready", dataAt };
	});
	confirmLastGood(etag, dataAt);
}

function report(problem: DataProblem | null): void {
	dataStatus.value = {
		...dataStatus.value,
		phase: schedule.value === null ? "failed" : "ready",
		problem,
	};
}

async function refresh(): Promise<void> {
	lastAttempt = Date.now();
	let answer = await fetchSessions();
	if (typeof answer === "string") return report(answer);
	apply(answer);
	if (isOld(answer.dataAt, answer.answeredAt)) {
		// The CDN answers with its old copy first and fetches a new one meanwhile.
		await new Promise((resolve) => setTimeout(resolve, SECOND_CHECK_AFTER));
		answer = await fetchSessions();
		if (typeof answer === "string") return report(answer);
		apply(answer);
	}
	report(isOld(dataStatus.value.dataAt, answer.answeredAt) ? "failed" : null);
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
	if (
		problem === "challenged" &&
		isOld(dataAt, Date.now() - deviceAhead) &&
		mayReload()
	) {
		location.reload();
	} else if (Date.now() - lastAttempt > RETRY_ON_RETURN_AFTER) {
		refreshData();
	}
}

async function start(): Promise<void> {
	const copy = await readLastGood();
	if (copy !== null) {
		try {
			batch(() => {
				schedule.value = copy.schedule;
				dataStatus.value = {
					phase: "ready",
					dataAt: copy.dataAt,
					problem: null,
				};
			});
			appliedEtag = copy.etag;
		} catch (error) {
			// The copy is only a head start; the request has to follow.
			reportError(error);
		}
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
