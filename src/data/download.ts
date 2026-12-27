const NEXT_PIECE_WITHIN = 55_000;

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

// Aborts the limit when the answer does not begin in time, or when no more of it arrives for 55 seconds.
export async function download(
	path: string,
	limit: AbortController,
	headers: Record<string, string> = {},
	onAnswer: () => void = () => {},
	answerWithin = NEXT_PIECE_WITHIN,
): Promise<Download> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const waitForData = (time: number) => {
		clearTimeout(timer);
		timer = setTimeout(() => limit.abort(), time);
	};
	waitForData(answerWithin);
	const response = await fetch(path, {
		cache: "no-cache",
		headers,
		signal: limit.signal,
	});
	waitForData(NEXT_PIECE_WITHIN);
	onAnswer();
	const answeredAt = Date.now();
	// The connection can also drop here, halfway through the body.
	const body = await readBody(response, () => waitForData(NEXT_PIECE_WITHIN));
	return { response, answeredAt, body };
}
