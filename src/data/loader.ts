import { batch } from "@preact/signals";
import type { DataProblem, Schedule } from "../core/types";
import { isPayload, reviveSchedule } from "../core/wire";
import { dataStatus, schedule } from "../state/store";
import { confirmLastGood, readLastGood, writeLastGood } from "./last-good";

const REFRESH_EVERY = 5 * 60_000;
const RETRY_ON_RETURN_AFTER = 60_000;
const GIVE_UP_AFTER = 55_000;
const OLD_AFTER = 10 * 60_000;
// Pauses between checks, so about 5, 20 and 60 seconds after an old answer.
const CHECK_AGAIN_AFTER = [5_000, 15_000, 40_000];
const RELOAD_AT_MOST_EVERY = 10 * 60_000;
const RELOAD_KEY = "sessions-reload-at";

interface Content {
	body: string;
	schedule: Schedule;
	etag: string;
}

interface Answer {
	content: Content | null;
	dataAt: Date;
	answeredAt: number;
}

let appliedEtag = "";
let lastAttempt = 0;
let running: Promise<void> | null = null;

const isOld = (dataAt: Date | null, at: number): boolean =>
	at - Number(dataAt) > OLD_AFTER;

// The CDN turns "x" into W/"x" when it compresses the answer.
const withoutWeakMark = (etag: string): string =>
	etag.startsWith("W/") ? etag.slice(2) : etag;

function ageOf(headers: Headers, at: number): number {
	const time = (name: string) => Date.parse(String(headers.get(name)));
	// Behind the CDN only Age is reliable: Date can be the time the copy was made, and a 304 has no X-Generated-At.
	const age = Number.parseInt(String(headers.get("age")), 10);
	if (!Number.isNaN(age)) return age * 1000;
	const generatedAt = time("x-generated-at");
	if (Number.isNaN(generatedAt)) return 0;
	const date = time("date");
	return Math.max((Number.isNaN(date) ? at : date) - generatedAt, 0);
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
	let dataAt: Date;
	let body: string;
	try {
		response = await fetch("/api/sessions", {
			cache: "no-cache",
			// Sent by the app, because then every browser passes the 304 on as it came.
			headers: appliedEtag === "" ? {} : { "If-None-Match": appliedEtag },
			signal: limit.signal,
		});
		waitForData();
		answeredAt = Date.now();
		dataAt = new Date(answeredAt - ageOf(response.headers, answeredAt));
		// The connection can also drop here, halfway through the body.
		body = await readBody(response, waitForData);
	} catch {
		return limit.signal.aborted ? "failed" : "offline";
	}
	const { headers } = response;
	if (response.status === 429 || headers.has("x-vercel-mitigated")) {
		return "challenged";
	}
	if (response.status === 304 && appliedEtag !== "") {
		return { content: null, dataAt, answeredAt };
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
	const etag = headers.get("etag") ?? "";
	if (etag !== "" && withoutWeakMark(etag) === withoutWeakMark(appliedEtag)) {
		return { content: null, dataAt, answeredAt };
	}
	try {
		const content = { body, schedule: reviveSchedule(payload), etag };
		return { content, dataAt, answeredAt };
	} catch {
		return "invalid";
	}
}

function apply({ content, dataAt, answeredAt }: Answer): void {
	const shownAt = Number(dataStatus.value.dataAt);
	// Another location of the CDN can still hold an older copy than the one shown. A shown time in the future comes from a device clock that has been set back since.
	if (dataAt.getTime() < shownAt && shownAt <= answeredAt) return;
	batch(() => {
		if (content !== null) {
			schedule.value = content.schedule;
			appliedEtag = content.etag;
			// Not awaited: slow storage must not hold up the next refresh.
			writeLastGood(content.body, content.etag, dataAt);
		}
		dataStatus.value = { ...dataStatus.value, phase: "ready", dataAt };
	});
	confirmLastGood(appliedEtag, dataAt);
}

function report(problem: DataProblem | null): void {
	dataStatus.value = {
		...dataStatus.value,
		phase: schedule.value === null ? "failed" : "ready",
		problem,
	};
}

async function check([pause, ...later]: number[]): Promise<DataProblem | null> {
	const answer = await fetchSessions();
	if (typeof answer === "string") return answer;
	apply(answer);
	const { dataAt, answeredAt } = answer;
	if (pause !== undefined && isOld(dataAt, answeredAt)) {
		// The CDN answers with its old copy first and fetches a new one meanwhile.
		await new Promise((resolve) => setTimeout(resolve, pause));
		return check(later);
	}
	return isOld(dataStatus.value.dataAt, answeredAt) ? "failed" : null;
}

async function refresh(): Promise<void> {
	lastAttempt = Date.now();
	report(await check(CHECK_AGAIN_AFTER));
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
	if (problem === "challenged" && isOld(dataAt, Date.now()) && mayReload()) {
		location.reload();
	} else if (Date.now() - lastAttempt > RETRY_ON_RETURN_AFTER) {
		refreshData();
	}
}

async function start(): Promise<void> {
	const copy = await readLastGood();
	if (copy !== null) {
		// First, because showing the copy can already start the refresh.
		appliedEtag = copy.etag;
		try {
			batch(() => {
				schedule.value = copy.schedule;
				dataStatus.value = {
					phase: "ready",
					dataAt: copy.dataAt,
					problem: null,
				};
			});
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
