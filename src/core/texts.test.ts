import { describe, expect, it } from "bun:test";
import { firstText, textsOf } from "./texts";
import type { Session } from "./types";

const short = "a".repeat(79);
const edge = "b".repeat(80);
const long = "c".repeat(81);

describe("textsOf", () => {
	it("shows nothing without a text", () => {
		expect(textsOf({})).toEqual({ shown: [] });
		expect(textsOf({ description: "", abstract: "" })).toEqual({ shown: [] });
	});

	it("shows the only text, however long", () => {
		expect(textsOf({ description: long })).toStrictEqual({ shown: [long] });
		expect(textsOf({ abstract: short })).toEqual({ shown: [short] });
	});

	it("shows both, the short one first, when one has fewer than 80 characters", () => {
		const both = { shown: [short, long] };
		expect(textsOf({ abstract: short, description: long })).toEqual(both);
		expect(textsOf({ abstract: long, description: short })).toEqual(both);
	});

	it("tucks the longer one away from 80 characters on", () => {
		const both = { shown: [edge], more: long };
		expect(textsOf({ abstract: edge, description: long })).toEqual(both);
		expect(textsOf({ abstract: long, description: edge })).toEqual(both);
	});

	it("shows the abstract when both are as long", () => {
		expect(
			textsOf({ abstract: edge, description: "d".repeat(80) }),
		).toMatchObject({ shown: [edge] });
	});
});

describe("firstText", () => {
	it("gives the first shown text or nothing", () => {
		expect(firstText({ abstract: long, description: edge } as Session)).toBe(
			edge,
		);
		expect(firstText({} as Session)).toBe("");
	});
});
