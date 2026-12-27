import { join } from "node:path";
import { SNAPSHOT_PATH } from "../src/core/wire";
import { readFeed } from "../src/feed/handler";

const TRY_FOR_MS = 180_000;
const ONE_TRY_MS = 100_000;
const PAUSES_MS = [10_000, 30_000, 60_000];

export async function takeSnapshot(dir: string): Promise<string> {
	const end = Date.now() + TRY_FOR_MS;
	let reason = "";
	for (const pause of [0, ...PAUSES_MS]) {
		if (Date.now() + pause >= end) break;
		await Bun.sleep(pause);
		const left = end - Date.now();
		const read = await readFeed(Math.min(ONE_TRY_MS, left));
		if (typeof read !== "string") {
			await Bun.write(join(dir, SNAPSHOT_PATH), JSON.stringify(read));
			return `Snapshot written: ${read.payload.sessions.length} sessions`;
		}
		reason = read;
	}
	return `No snapshot written: ${reason}`;
}

if (import.meta.main) {
	console.log(await takeSnapshot(join(import.meta.dir, "../dist")));
}
