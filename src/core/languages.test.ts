import { describe, expect, it } from "bun:test";
import { languageName, normalizeLanguages } from "./languages";

describe("normalizeLanguages", () => {
	it("cuts the region, lowers the case and drops repeats in order", () => {
		expect(normalizeLanguages(["de-DE", "EN", "de", "zh-Hant-TW"])).toEqual([
			"de",
			"en",
			"zh",
		]);
		expect(normalizeLanguages([])).toEqual([]);
	});
});

describe("languageName", () => {
	it("names languages in English", () => {
		expect(["en", "de", "nl"].map(languageName)).toEqual([
			"English",
			"German",
			"Dutch",
		]);
	});

	it("shows an unknown code in capitals", () => {
		expect(languageName("qx")).toBe("QX");
	});

	it("shows an invalid code in capitals", () => {
		expect(languageName("x")).toBe("X");
	});
});
