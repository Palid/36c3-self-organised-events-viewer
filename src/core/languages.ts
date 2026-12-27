const names = new Intl.DisplayNames(["en"], {
	type: "language",
	fallback: "none",
});

export const normalizeLanguages = (codes: readonly string[]): string[] => [
	...new Set(codes.map((code) => code.toLowerCase().replace(/-.*/, ""))),
];

export const readsGerman = (browserLanguages: readonly string[]): boolean =>
	normalizeLanguages(browserLanguages).includes("de");

export const languageName = (code: string): string => {
	try {
		return names.of(code) ?? code.toUpperCase();
	} catch {
		return code.toUpperCase();
	}
};
