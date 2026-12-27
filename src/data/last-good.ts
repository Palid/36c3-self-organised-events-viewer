import type { Payload } from "../core/types";

export async function writeLastGood(
	_body: string,
	_etag: string,
	_dataAt: Date,
): Promise<void> {}

export async function readLastGood(): Promise<{
	payload: Payload;
	etag: string;
	dataAt: Date;
} | null> {
	return null;
}
