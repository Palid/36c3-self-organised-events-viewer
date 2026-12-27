import { isSnapshot, reviveSchedule, SNAPSHOT_PATH } from "../core/wire";
import { download } from "./download";
import type { Copy } from "./last-good";

export async function readSnapshot(
	limit: AbortController,
	onAnswer?: () => void,
): Promise<Copy | null> {
	try {
		const { response, body } = await download(
			SNAPSHOT_PATH,
			limit,
			{},
			onAnswer,
		);
		const snapshot: unknown = JSON.parse(body);
		if (!response.ok || !isSnapshot(snapshot)) return null;
		const { generatedAt, etag, payload } = snapshot;
		return {
			body: JSON.stringify(payload),
			schedule: reviveSchedule(payload),
			etag,
			dataAt: new Date(generatedAt),
			fromSnapshot: true,
		};
	} catch {
		// Not every release has a snapshot; the app then says that there are no sessions.
		return null;
	}
}
