const HUB_ORIGIN = "https://events.ccc.de";

// Without the slashes a browser reads "https:page" as a path on the current site.
export const isWebAddress = (value: string): boolean =>
	/^https?:\/\//i.test(value) && URL.canParse(value);

// The hub's own texts link to its pages by path. Browsers read "/\" as "//" and drop tabs and line breaks, so both could name another host.
export const linkAddress = (value: string): string | null => {
	if (isWebAddress(value)) return value;
	if (!/^\/[^/\\]/.test(value) || /[\s\p{Cc}]/u.test(value)) return null;
	const { href, origin } = new URL(value, HUB_ORIGIN);
	// Stryker disable next-line ConditionalExpression,LogicalOperator: a second barrier, since no path that gets here is known to leave the host
	return isWebAddress(href) && origin === HUB_ORIGIN ? href : null;
};
