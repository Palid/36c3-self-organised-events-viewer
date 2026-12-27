// Without the slashes a browser reads "https:page" as a path on the current site.
export const isWebAddress = (value: string): boolean =>
	/^https?:\/\//i.test(value) && URL.canParse(value);
