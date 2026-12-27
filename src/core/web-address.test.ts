import { expect, test } from "bun:test";
import { isWebAddress, linkAddress } from "./web-address";

test.each([
	["https://c3.example/a?b=c#d", true],
	["http://c3.example", true],
	["HTTPS://C3.example/", true],
	["https:c3.example", false],
	["https://", false],
	["xhttps://c3.example", false],
	["//c3.example", false],
	["/congress", false],
	["javascript://c3.example", false],
	["", false],
])("%p is a web address: %p", (value, expected) => {
	expect(isWebAddress(value)).toBe(expected);
});

const HUB = "https://events.ccc.de";

test.each([
	["https://c3.example/a", "https://c3.example/a"],
	["http://c3.example", "http://c3.example"],
	["/congress/2026/hub/?a=b#c", `${HUB}/congress/2026/hub/?a=b#c`],
	["/a", `${HUB}/a`],
	["/", `${HUB}/`],
	["/.//evil.example", `${HUB}//evil.example`],
	["/@evil.example", `${HUB}/@evil.example`],
	["//events.ccc.de/x", `${HUB}/x`],
	["/\\events.ccc.de/x", `${HUB}/x`],
	["/@evil.example/", `${HUB}/@evil.example/`],
	["/:80@evil.example/", `${HUB}/:80@evil.example/`],
	["/.evil.example", `${HUB}/.evil.example`],
	["/%2f%2fevil.example", `${HUB}/%2f%2fevil.example`],
	["/%5cevil.example", `${HUB}/%5cevil.example`],
	["/..//evil.example", `${HUB}//evil.example`],
	["/a\\\\evil.example", `${HUB}/a//evil.example`],
	["/https://evil.example", `${HUB}/https://evil.example`],
	[`/${"a".repeat(4999)}`, `${HUB}/${"a".repeat(4999)}`],
])("%p leads to %p", (value, expected) => {
	expect(linkAddress(value)).toBe(expected);
});

test.each([
	"",
	"//evil.example/x",
	"///evil.example/x",
	"/\\/evil.example",
	"/\\\\evil.example",
	"//events.ccc.de@evil.example/",
	"//events.ccc.de.evil.example/",
	"//events.ccc.de:8443/",
	"//",
	"//[",
	"a/",
	"/\\evil.example/x",
	"\\/evil.example",
	"\\\\evil.example",
	"/\t/evil.example",
	"/\n/evil.example",
	"/\r\n/evil.example",
	"/\u0000/evil.example",
	"/a\tb",
	"/a\n",
	"/a\u007f",
	"/a b",
	" /a",
	"\t/a",
	"./a",
	"../a",
	"a",
	"a/b",
	"#a",
	"?a",
	"https:a",
	"javascript:alert(1)",
	"mailto:me@c3.example",
	"ftp://events.ccc.de/",
])("%p leads nowhere", (value) => {
	expect(linkAddress(value)).toBeNull();
});
