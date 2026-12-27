// Stryker disable next-line ArrayDeclaration: an empty list uses the machine's language, which the tests cannot change
const names = new Intl.DisplayNames(["en"], {
	type: "language",
	fallback: "none",
});

export const normalizeLanguages = (codes: readonly string[]): string[] => [
	...new Set(codes.map((code) => code.toLowerCase().replace(/-.*/, ""))),
];

export const languageName = (code: string): string => {
	try {
		return names.of(code) ?? code.toUpperCase();
	} catch {
		return code.toUpperCase();
	}
};
