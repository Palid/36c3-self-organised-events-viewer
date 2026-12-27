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

	it("names them in English on a machine set to German", async () => {
		const { DisplayNames } = Intl;
		class GermanByDefault extends DisplayNames {
			constructor(locales: string[], options: Intl.DisplayNamesOptions) {
				super(locales.length ? locales : "de", options);
			}
		}
		Object.assign(Intl, { DisplayNames: GermanByDefault });
		const freshCopy = "./languages?german";
		const { languageName: nameOf } = await import(freshCopy).finally(() =>
			Object.assign(Intl, { DisplayNames }),
		);
		expect(nameOf("de")).toBe("German");
	});

	it("shows an unknown code in capitals", () => {
		expect(languageName("qx")).toBe("QX");
	});

	it("shows an invalid code in capitals", () => {
		expect(languageName("x")).toBe("X");
	});
});
