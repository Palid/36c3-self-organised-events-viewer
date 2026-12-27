import { describe, expect, it } from "bun:test";
import { firstText, searchableText, textsOf } from "./texts";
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

describe("textsOf with marks", () => {
	it("counts the characters a visitor reads", () => {
		const linked = `[${short}](https://c3.example/)`;
		expect(textsOf({ abstract: linked, description: long })).toEqual({
			shown: [linked, long],
		});
		const bold = `**${"b".repeat(78)}**`;
		expect(textsOf({ abstract: short, description: bold }).shown).toEqual([
			bold,
			short,
		]);
	});

	it("leaves out a text that shows nothing", () => {
		expect(textsOf({ abstract: "---", description: long })).toEqual({
			shown: [long],
		});
	});
});

describe("firstText", () => {
	it("gives the first shown text or nothing", () => {
		expect(firstText({ abstract: long, description: edge } as Session)).toBe(
			edge,
		);
		expect(firstText({} as Session)).toBe("");
	});

	it("leaves the marks out", () => {
		expect(firstText({ description: "**a** b" } as Session)).toBe("a b");
	});
});

describe("searchableText", () => {
	it("holds both texts without their marks", () => {
		const s = { description: "**a** b", abstract: "# c" } as Session;
		expect(searchableText(s)).toBe("a b\nc");
		expect(searchableText({} as Session)).toBe("\n");
	});
});

it("reads the texts of a session once for the line and the search", () => {
	let reads = 0;
	const s = {
		get description() {
			reads++;
			return "**a**";
		},
	} as Session;
	expect(firstText(s)).toBe("a");
	const before = reads;
	expect([firstText(s), searchableText(s)]).toEqual(["a", "a\n"]);
	expect(reads).toBe(before);
});
