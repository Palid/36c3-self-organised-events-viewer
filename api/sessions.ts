export function GET(_request: Request): Promise<Response> {
	return Promise.resolve(new Response(null, { status: 503 }));
}
