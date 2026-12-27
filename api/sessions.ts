import { handleSessions } from "../src/feed/handler";

export function GET(request: Request): Promise<Response> {
	return handleSessions(request);
}
