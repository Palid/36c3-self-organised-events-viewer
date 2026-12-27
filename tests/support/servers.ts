export const PREVIEW_PORT = Number(process.env.E2E_PORT ?? 24173);
export const DEBUG_PORT = PREVIEW_PORT + 1;
export const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;
export const DEBUG_URL = `http://127.0.0.1:${DEBUG_PORT}`;
