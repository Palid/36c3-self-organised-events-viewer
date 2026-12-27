const HUB_ORIGIN = "https://events.ccc.de";

// Without the slashes a browser reads "https:page" as a path on the current site.
export const isWebAddress = (value: string): boolean =>
	/^https?:\/\//i.test(value) && URL.canParse(value);

// The hub's own texts link to its pages by path. A path such as "//host" or "/\host" names another host, so what counts is where the address leads.
export const linkAddress = (value: string): string | null => {
	if (isWebAddress(value)) return value;
	if (!value.startsWith("/") || /[\s\p{Cc}]/u.test(value)) return null;
	if (!URL.canParse(value, HUB_ORIGIN)) return null;
	const { href, origin } = new URL(value, HUB_ORIGIN);
	return origin === HUB_ORIGIN ? href : null;
};
