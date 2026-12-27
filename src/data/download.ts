const GIVE_UP_AFTER = 55_000;

interface Download {
	response: Response;
	answeredAt: number;
	body: string;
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

// Aborts the limit when no data arrives for 55 seconds.
export async function download(
	path: string,
	limit: AbortController,
	headers: Record<string, string> = {},
	onAnswer: () => void = () => {},
): Promise<Download> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const waitForData = () => {
		clearTimeout(timer);
		timer = setTimeout(() => limit.abort(), GIVE_UP_AFTER);
	};
	waitForData();
	const response = await fetch(path, {
		cache: "no-cache",
		headers,
		signal: limit.signal,
	});
	waitForData();
	onAnswer();
	const answeredAt = Date.now();
	// The connection can also drop here, halfway through the body.
	const body = await readBody(response, waitForData);
	return { response, answeredAt, body };
}
