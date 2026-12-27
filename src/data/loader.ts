import { batch } from "@preact/signals";
import type { DataProblem, Schedule } from "../core/types";
import { isPayload, reviveSchedule } from "../core/wire";
import { dataStatus, schedule } from "../state/store";
import { download } from "./download";
import {
	type Copy,
	confirmLastGood,
	readLastGood,
	writeLateCopy,
	writeLastGood,
	writeSnapshot,
} from "./last-good";
import { readSnapshot } from "./snapshot";

// Longer than the 100 seconds that the function waits for the feed.
const ANSWER_WITHIN = 110_000;
const REFRESH_EVERY = 5 * 60_000;
const RETRY_ON_RETURN_AFTER = 60_000;
const GIVE_UP_ON_RETURN_AFTER = 10_000;
const SNAPSHOT_AFTER = 5_000;
const OLD_AFTER = 10 * 60_000;
// Pauses between checks, so about 5, 20 and 60 seconds after an old answer.
const CHECK_AGAIN_AFTER = [5_000, 15_000, 40_000];
const RELOAD_AT_MOST_EVERY = 10 * 60_000;
const RELOAD_KEY = "sessions-reload-at";
const GIVEN_UP = Symbol();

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
let unanswered: { limit: AbortController; since: number } | null = null;
let snapshotLimit = new AbortController();
let snapshotShown: boolean | undefined;
let failure: DataProblem | null = null;

const isOld = (dataAt: Date | null, at: number): boolean =>
	at - Number(dataAt) > OLD_AFTER;

// The snapshot has the build machine's time, which no other clock can judge, so it always counts as old.
const showsOldData = (at: number): boolean =>
	snapshotShown === true || isOld(dataStatus.value.dataAt, at);

// A shown time in the future comes from a device clock that has been set back since.
const isOlder = (
	dataAt: Date | null,
	shownAt: Date | null,
	at: number,
): boolean => Number(dataAt) < Number(shownAt) && Number(shownAt) <= at;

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

async function fetchSessions(
	onAnswer: () => void,
): Promise<Answer | DataProblem | typeof GIVEN_UP> {
	const limit = new AbortController();
	unanswered = { limit, since: Date.now() };
	const tag = appliedEtag;
	const answer = await download(
		"/api/sessions",
		limit,
		// Sent by the app, because then every browser passes the 304 on as it came.
		tag === "" ? {} : { "If-None-Match": tag },
		() => {
			unanswered = null;
			onAnswer();
		},
		ANSWER_WITHIN,
	).catch(() => null);
	if (answer === null) {
		if (limit.signal.reason === GIVEN_UP) return GIVEN_UP;
		return limit.signal.aborted ? "failed" : "offline";
	}
	const { response, answeredAt, body } = answer;
	const { headers } = response;
	const dataAt = new Date(answeredAt - ageOf(headers, answeredAt));
	if (response.status === 429 || headers.has("x-vercel-mitigated")) {
		return "challenged";
	}
	if (response.status === 304 && tag !== "") {
		// A copy that was read late can have replaced the sessions that this answer confirms.
		return tag === appliedEtag
			? { content: null, dataAt, answeredAt }
			: fetchSessions(onAnswer);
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
	// Another location of the CDN can still hold an older copy than the one shown.
	const older = isOlder(dataAt, dataStatus.value.dataAt, answeredAt);
	// The function reads the feed after the build that took the snapshot, whatever the clocks say.
	if (older && !snapshotShown) return;
	snapshotLimit.abort();
	snapshotShown = false;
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

function showCopy(copy: Copy, problem: DataProblem | null): void {
	// First, because showing the copy can already start the refresh.
	appliedEtag = copy.etag;
	snapshotShown = copy.fromSnapshot;
	try {
		batch(() => {
			schedule.value = copy.schedule;
			dataStatus.value = {
				phase: "ready",
				dataAt: copy.dataAt,
				problem: problem ?? (copy.fromSnapshot ? "failed" : null),
			};
		});
	} catch (error) {
		// The copy is only a head start; the request has to follow.
		reportError(error);
	}
}

function showLate(copy: Copy | null): void {
	if (copy === null) return;
	const { dataAt, problem } = dataStatus.value;
	const at = Date.now();
	if (schedule.value !== null) {
		if (copy.fromSnapshot) return;
		if (!snapshotShown) {
			if (!isOlder(dataAt, copy.dataAt, at)) return;
			// The older answer has taken its place in storage.
			writeLateCopy(copy, () => schedule.value === copy.schedule);
		}
	}
	snapshotLimit.abort();
	showCopy(copy, failure ?? (isOld(copy.dataAt, at) ? problem : null));
}

async function showSnapshot(
	limit: AbortController,
	onAnswer: () => void,
): Promise<boolean> {
	const snapshot = await readSnapshot(limit, onAnswer);
	if (snapshot === null) return false;
	// Another tab can have stored newer sessions in the meantime.
	const stored = await readLastGood(showLate);
	if (!limit.signal.aborted) {
		const copy = stored?.fromSnapshot === false ? stored : snapshot;
		showCopy(copy, isOld(copy.dataAt, Date.now()) ? "failed" : null);
		// Stored, so that the next visit shows it at once, also without a connection.
		writeSnapshot(
			snapshot,
			() => schedule.value === snapshot.schedule,
			showLate,
		);
	}
	return true;
}

async function check(
	[pause, ...later]: number[],
	onAnswer: () => void,
): Promise<DataProblem | typeof GIVEN_UP | null> {
	const answer = await fetchSessions(onAnswer);
	if (answer === GIVEN_UP) return answer;
	if (typeof answer === "string") {
		failure = answer;
		return answer;
	}
	failure = null;
	apply(answer);
	const { dataAt, answeredAt } = answer;
	if (pause !== undefined && isOld(dataAt, answeredAt)) {
		// The CDN answers with its old copy first and fetches a new one meanwhile.
		await new Promise((resolve) => setTimeout(resolve, pause));
		return check(later, onAnswer);
	}
	return showsOldData(answeredAt) ? "failed" : null;
}

async function refresh(): Promise<void> {
	lastAttempt = Date.now();
	let snapshot: Promise<boolean> | undefined;
	let arriving = false;
	const askForSnapshot = () => {
		if (snapshot === undefined) {
			snapshotLimit = new AbortController();
			snapshot = showSnapshot(snapshotLimit, () => {
				arriving = true;
			}).finally(() => {
				arriving = false;
			});
		}
		return snapshot;
	};
	const askWithoutSessions = () => {
		if (schedule.value === null) askForSnapshot();
	};
	const timer = setTimeout(askWithoutSessions, SNAPSHOT_AFTER);
	const ask = async (): Promise<DataProblem | null> => {
		const problem = await check(CHECK_AGAIN_AFTER, () => clearTimeout(timer));
		if (problem !== GIVEN_UP) return problem;
		// A snapshot that hangs or failed on the lost connection can succeed on the new one.
		if (snapshot !== undefined && !arriving) {
			snapshotLimit.abort();
			snapshot = undefined;
			askWithoutSessions();
		}
		return ask();
	};
	const problem = await ask();
	const arrived = schedule.value === null && (await askForSnapshot());
	// A snapshot that arrives after the failure proves that there is a connection.
	if (arrived && failure === "offline") failure = "failed";
	report(failure ?? problem);
}

export function refreshData(): Promise<void> {
	running ??= refresh().finally(() => {
		running = null;
	});
	return running;
}

function onOnline(): void {
	// The request can hang on the connection that was lost. The refresh it belongs to then starts a new one.
	unanswered?.limit.abort(GIVEN_UP);
	refreshData();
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
	const { problem } = dataStatus.value;
	if (problem === "challenged" && showsOldData(Date.now()) && mayReload()) {
		location.reload();
		return;
	}
	if (
		unanswered !== null &&
		Date.now() - unanswered.since > GIVE_UP_ON_RETURN_AFTER
	) {
		unanswered.limit.abort(GIVEN_UP);
	}
	if (Date.now() - lastAttempt > RETRY_ON_RETURN_AFTER) refreshData();
}

async function start(): Promise<void> {
	const copy = await readLastGood(showLate);
	if (copy) showCopy(copy, null);
	refreshData();
	setInterval(() => {
		if (document.visibilityState === "visible") refreshData();
	}, REFRESH_EVERY);
	document.addEventListener("visibilitychange", onVisibilityChange);
	window.addEventListener("online", onOnline);
}

export function startData(): void {
	start();
}

export function retryData(): void {
	if (dataStatus.value.problem === "challenged") location.reload();
	else refreshData();
}
