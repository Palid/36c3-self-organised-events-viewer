import { expect, test } from "bun:test";
import { isWebAddress } from "./web-address";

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
