import { describe, expect, it } from "bun:test";
import * as v from "valibot";
import { eventSchema, labelSchema } from "./schema";

describe("eventSchema", () => {
	it("ignores keys the app does not read", () => {
		const event = {
			guid: "a",
			title: "Knots",
			start: "2026-12-27T12:00:00+01:00",
			end: "2026-12-27T13:00:00+01:00",
			url: "https://events.ccc.de/",
		};
		const parsed = v.parse(eventSchema, { ...event, code: 7, links: "none" });
		expect(parsed).toMatchObject(event);
		expect(parsed).not.toHaveProperty("code");
		expect(parsed).not.toHaveProperty("links");
	});
});

describe("labelSchema", () => {
	it.each([
		[
			{ title: " Knots ", guid: " a " },
			{ title: "Knots", guid: "a" },
		],
		[
			{ title: " ", guid: "a" },
			{ title: "", guid: "a" },
		],
		[{ title: 7 }, { title: "", guid: "" }],
		[null, { title: "", guid: "" }],
	])("reads %p as %p", (entry, label) => {
		expect(v.parse(labelSchema, entry)).toEqual(label);
	});
});
