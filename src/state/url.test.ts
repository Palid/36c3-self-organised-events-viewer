import { describe, expect, it } from "bun:test";
import type { Day, UrlState } from "../core/types";
import { dayToOpen, formatUrl, nextStep, parseUrl } from "./url";

const EMPTY: UrlState = { day: null, view: null, text: "", session: null };

describe("parseUrl", () => {
	it("reads day, view, search text and session", () => {
		expect(parseUrl("?day=3&view=table&q=caf%C3%A9+%26+tea&s=a%2Fb")).toEqual({
			day: 3,
			view: "table",
			text: "café & tea",
			session: "a/b",
		});
	});

	it("knows every view", () => {
		for (const view of ["list", "table", "plan"] as const) {
			expect(parseUrl(`?view=${view}`)).toEqual({ ...EMPTY, view });
		}
	});

	it("is empty without parameters or with blank ones", () => {
		expect(parseUrl("")).toEqual(EMPTY);
		expect(parseUrl("?day=&view=&q=&s=")).toEqual(EMPTY);
	});

	it("takes only whole numbers from 1 as a day", () => {
		expect(parseUrl("?day=12").day).toBe(12);
		for (const day of ["0", "-1", "1.5", "1e1", "x1", "1x", "%201", "NaN"]) {
			expect(parseUrl(`?day=${day}`).day).toBeNull();
		}
	});

	it("ignores unknown views and broken escapes", () => {
		expect(parseUrl("?view=Table").view).toBeNull();
		expect(parseUrl("?view=constructor").view).toBeNull();
		expect(parseUrl("?q=100%&s=%E0%A4").text).toBe("100%");
	});
});

describe("formatUrl", () => {
	const state: UrlState = { day: 2, view: "plan", text: "", session: null };

	it("always writes day and view, search and session only when set", () => {
		expect(formatUrl(state, new URLSearchParams())).toBe("?day=2&view=plan");
		expect(
			formatUrl({ ...state, text: "a b", session: "x" }, new URLSearchParams()),
		).toBe("?day=2&view=plan&q=a+b&s=x");
	});

	it("keeps other parameters and replaces its own", () => {
		const keep = new URLSearchParams("debug=sample&day=9&day=8&q=old&s=old");
		expect(formatUrl(state, keep)).toBe("?debug=sample&day=2&view=plan");
		expect(keep.get("q")).toBe("old");
	});

	it("leaves out a day that is not known yet", () => {
		const keep = new URLSearchParams("day=x");
		expect(formatUrl({ ...state, day: null }, keep)).toBe("?view=plan");
	});

	it("is read back unchanged", () => {
		const full: UrlState = {
			day: 4,
			view: "list",
			text: " 50% + ä&s=1#? ",
			session: "id=1&day=2",
		};
		expect(parseUrl(formatUrl(full, new URLSearchParams()))).toEqual(full);
	});
});

describe("dayToOpen", () => {
	const days: Day[] = [27, 28, 29].map((date, i) => ({
		index: i + 1,
		date: `2026-12-${date}`,
		start: new Date(`2026-12-${date}T06:00:00+01:00`),
		end: new Date(`2026-12-${date + 1}T06:00:00+01:00`),
	}));
	const night = new Date("2026-12-29T05:59:00+01:00");

	it("is the day asked for when the congress has it", () => {
		expect(dayToOpen(3, days, night)).toBe(3);
	});

	it("is the current congress day otherwise", () => {
		expect(dayToOpen(null, days, night)).toBe(2);
		expect(dayToOpen(9, days, night)).toBe(2);
	});
});

describe("nextStep", () => {
	const plain = { layer: null, session: null };
	const details = { layer: "details", session: "a" } as const;
	const filters = { layer: "filters", session: null } as const;
	const nothing = { filters: false, session: null };

	it("adds an entry for the first session and for the filters", () => {
		expect(nextStep(plain, { ...nothing, session: "a" })).toBe("details");
		expect(nextStep(plain, { ...nothing, filters: true })).toBe("filters");
		expect(nextStep(details, { filters: true, session: "a" })).toBe("filters");
	});

	it("goes back when what the entry was added for is closed", () => {
		expect(nextStep(details, nothing)).toBe("back");
		expect(nextStep(filters, nothing)).toBe("back");
	});

	it("replaces the entry for everything else", () => {
		expect(nextStep(plain, nothing)).toBe("replace");
		expect(nextStep(details, { ...nothing, session: "b" })).toBe("replace");
		expect(nextStep(filters, { ...nothing, filters: true })).toBe("replace");
	});

	it("replaces the entry when a session from a shared link is closed", () => {
		const shared = { layer: null, session: "a" };
		expect(nextStep(shared, { ...nothing, session: "a" })).toBe("replace");
		expect(nextStep(shared, nothing)).toBe("replace");
	});
});
