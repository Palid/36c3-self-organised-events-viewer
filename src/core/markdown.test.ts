import { describe, expect, test } from "bun:test";
import { type Block, type Inline, plainText, readMarkdown } from "./markdown";

const inline = (nodes: Inline[]): string =>
	nodes
		.map((node) => {
			if (typeof node === "string") return node;
			if (node.kind === "code") return `{code ${node.text}}`;
			const children = inline(node.children);
			return node.kind === "link"
				? `{link ${node.href} ${children}}`
				: `{${node.kind} ${children}}`;
		})
		.join("");

const outline = (blocks: Block[]): string[] =>
	blocks.map((block) => {
		switch (block.kind) {
			case "paragraph":
				return inline(block.children);
			case "heading":
				return `heading ${block.depth}: ${inline(block.children)}`;
			case "code":
				return `code: ${block.text}`;
			case "quote":
				return `quote: ${outline(block.blocks).join(" / ")}`;
			case "rule":
				return "rule";
			case "table": {
				const rows = [block.head, ...block.rows].map((cells) =>
					cells.map(inline).join("; "),
				);
				return `table ${block.aligns.join(" ")}: [${rows.join("] [")}]`;
			}
			default: {
				const items = block.items.map(({ number, children, lists }) =>
					[number ?? "-", inline(children), ...outline(lists)].join(" "),
				);
				return `${block.ordered ? "ol" : "ul"}: [${items.join("] [")}]`;
			}
		}
	});

const read = (text: string) => outline(readMarkdown(text));

describe("text without marks", () => {
	test.each([
		"One line.",
		"One line.\nAnother line.\n\nA second paragraph.",
		"Bürger*innen und Hacker*innen",
		"trans masc* people and FLINTA* only",
		"snake_case_name and __init__py",
		"3*4*5 and 2 * 3 * 4",
		"#hashtag at the start",
		"Doors open in\n2026. Or later.",
		"~3 minutes, ~4 at most~",
		"-> there are several kits",
		">18 only",
		"Doors for\n>18 only",
		">>> a",
		"<script>alert(1)</script>",
		"&lt;b&gt; &amp; &#106;",
		"C:\\Users",
		"-",
		"[a] (b) [c",
		"an array[0]",
		"a **** b",
	])("%p stays as it is", (text) => {
		expect(plainText(text)).toBe(text);
		expect(read(text)).toEqual(text.split("\n\n"));
	});

	test("reads every kind of line end and ignores space around lines", () => {
		expect(read("a  \r\nb\rc\n \t \n\n\n  d\n   e")).toEqual([
			"a\nb\nc",
			"d\ne",
		]);
	});

	test("gives nothing for an empty text", () => {
		expect(readMarkdown("")).toEqual([]);
		expect(readMarkdown(" \n\n")).toEqual([]);
	});
});

describe("marks within a line", () => {
	test.each([
		["a **b** c", "a {bold b} c"],
		["a *b* c", "a {italic b} c"],
		["a _b_ c", "a {italic b} c"],
		["a __b__ c", "a {bold b} c"],
		["a ~~b~~ c", "a {struck b} c"],
		["***a***", "{italic {bold a}}"],
		["***a** b*", "{italic {bold a} b}"],
		["*a **b***", "{italic a {bold b}}"],
		["**a *b***", "{bold a {italic b}}"],
		["**a *b* c**", "{bold a {italic b} c}"],
		["*_a_*", "{italic {italic a}}"],
		["**a**bc", "{bold a}bc"],
		["x**a**", "x{bold a}"],
		["**a**: b", "{bold a}: b"],
		["(**a**)", "({bold a})"],
		["**a\nb**", "{bold a\nb}"],
		["**Künstler*innen**", "{bold Künstler*innen}"],
		["*Künstler*innen*", "{italic Künstler*innen}"],
		["_@a_b._", "{italic @a_b.}"],
		["*1*2*", "{italic 1*2}"],
		["** a**", "{bold  a}"],
		["**a **", "{bold a }"],
		["**a ** b", "{bold a } b"],
		["**a **b", "**a **b"],
		["b ** a**", "b ** a**"],
		["* a*", "ul: [- a*]"],
		["*a *", "*a *"],
		["_ a_", "_ a_"],
		["****a****", "****a****"],
		["x ~~~a~~~", "x ~~~a~~~"],
		["a ** b", "a ** b"],
	])("%p reads as %p", (text, expected) => {
		expect(read(text)).toEqual([expected]);
	});

	test.each([
		["**a", "**a"],
		["a**", "a**"],
		["*a **b*", "{italic a **b}"],
		["**a *b**", "{bold a *b}"],
		["*a* *b", "{italic a} *b"],
		["***a*", "**{italic a}"],
		["***a**", "*{bold a}"],
		["*a***", "{italic a}**"],
		["***a *b*", "***a {italic b}"],
		["*a* b***", "{italic a} b***"],
		["**a**b***", "{bold a}b***"],
		["*a _b* c_", "{italic a _b} c_"],
		["`a", "`a"],
		["``a`", "``a`"],
		["`a``", "`a``"],
		[
			"[a](https://c3.example",
			"[a]({link https://c3.example https://c3.example}",
		],
	])("keeps the open marks of %p", (text, expected) => {
		expect(read(text)).toEqual([expected]);
	});

	test.each([
		["`a`", "{code a}"],
		["``a b``!", "{code a b}!"],
		["`**a** <b>`", "{code **a** <b>}"],
		["**`a`**", "{bold {code a}}"],
	])("%p reads as code", (text, expected) => {
		expect(read(text)).toEqual([expected]);
	});

	test.each([
		["Techniker\\*innen \\*a\\*", "Techniker*innen *a*"],
		[
			"\\[a](https://c3.example/)",
			"[a]({link https://c3.example/ https://c3.example/})",
		],
		["a\\\nb", "a\nb"],
		["\\\\ \\~ \\_ \\`a\\`", "\\ ~ _ `a`"],
		["a\\b", "a\\b"],
	])("%p has escaped marks", (text, expected) => {
		expect(read(text)).toEqual([expected]);
	});
});

const C3 = "https://c3.example/";

describe("links", () => {
	test.each([
		[`[a b](${C3})`, `{link ${C3} a b}`],
		["[a](HTTP://c3.example)", "{link HTTP://c3.example a}"],
		[`x [a](${C3}) y`, `x {link ${C3} a} y`],
		[`[**a**](${C3})`, `{link ${C3} {bold a}}`],
		[`**[a](${C3})**`, `{bold {link ${C3} a}}`],
		[`[a \`b\`](${C3})`, `{link ${C3} a {code b}}`],
		[`[a [b]](${C3})`, `{link ${C3} a [b]}`],
		[`[a](${C3}b_(c)_(d)e)f`, `{link ${C3}b_(c)_(d)e a}f`],
		[`[a](<${C3}>)`, `{link ${C3} a}`],
		[`[a](${C3} "Title")`, `{link ${C3} a}`],
		[`[a](${C3} 'Title')`, `{link ${C3} a}`],
		[`[a](${C3}  "")`, `{link ${C3} a}`],
		[`[a]([url](${C3}))b`, `{link ${C3} a}b`],
		[`[${C3}](${C3}b)`, `{link ${C3}b ${C3}}`],
		[`[**${C3}** \`c\`](${C3}b)`, `{link ${C3}b {bold ${C3}} {code c}}`],
		[`[a [b](${C3}b) c](${C3}c)`, `{link ${C3}c a b c}`],
		["[a](/congress/#b)", "{link https://events.ccc.de/congress/#b a}"],
		["[a]([url](/congress/))", "{link https://events.ccc.de/congress/ a}"],
		["![a](/b.png)", "{link https://events.ccc.de/b.png a}"],
		[`[](${C3})`, `{link ${C3} ${C3}}`],
		[`[ ](${C3})`, `{link ${C3} ${C3}}`],
		[`*[a*](${C3})`, `*{link ${C3} a*}`],
		[`[a] [b](${C3})`, `[a] {link ${C3} b}`],
		[`![a](${C3}b.png)`, `{link ${C3}b.png a}`],
		[`![](${C3}b.png)`, `{link ${C3}b.png ${C3}b.png}`],
		[`[![a](${C3}b.png)](${C3})`, `{link ${C3} a}`],
	])("%p reads as %p", (text, expected) => {
		expect(read(text)).toEqual([expected]);
	});

	test.each([
		["http://c3.example", "{link http://c3.example http://c3.example}"],
		["<http://c3.example>", "{link http://c3.example http://c3.example}"],
		[`${C3}a_(bcd)_efg`, `{link ${C3}a_(bcd)_efg ${C3}a_(bcd)_efg}`],
		[`a](${C3}) b`, `a]({link ${C3} ${C3}}) b`],
		[C3, `{link ${C3} ${C3}}`],
		[
			"see HTTPS://c3.example",
			"see {link HTTPS://c3.example HTTPS://c3.example}",
		],
		[`(${C3})`, `({link ${C3} ${C3}})`],
		[`${C3}a_(b)_(c)d.`, `{link ${C3}a_(b)_(c)d ${C3}a_(b)_(c)d}.`],
		[`**${C3}**`, `{bold {link ${C3} ${C3}}}`],
		[`_${C3}a_b_`, `{italic {link ${C3}a_b ${C3}a_b}}`],
		[`${C3}a?!…`, `{link ${C3}a?!… ${C3}a?!…}`],
		[`“${C3}”, b`, `“{link ${C3} ${C3}}”, b`],
		[`"${C3}"`, `"{link ${C3} ${C3}}"`],
		[`[${C3}]`, `[{link ${C3} ${C3}}]`],
		[`<${C3}a.>`, `{link ${C3}a. ${C3}a.}`],
		[`<${C3} b`, `<{link ${C3} ${C3}} b`],
		["<https:c3>", "<https:c3>"],
		["https://", "https://"],
		["https://.", "https://."],
		["xhttps://c3.example", "xhttps://c3.example"],
		["9https://c3.example", "9https://c3.example"],
		["www.c3.example", "www.c3.example"],
	])("%p has a bare address", (text, expected) => {
		expect(read(text)).toEqual([expected]);
	});

	test.each([
		["[a](/\\c3.example/)", "a"],
		["[a](\\/congress/)", "a"],
		["[a](./congress/)", "a"],
		["[a](../congress/)", "a"],
		["[a](congress)", "a"],
		["see /congress/ here", "see /congress/ here"],
		["[a](/\t/c3.example)", "[a](/\t/c3.example)"],
		["[a](/\n/c3.example)", "[a](/\n/c3.example)"],
		["![a](//c3.example/b.png)", "a"],
		["[a](//c3.example/)", "a"],
		["[a](#top)", "a"],
		["[a]()", "a"],
		["[a](mailto:me@c3.example)", "a"],
		["[*a*](https:c3.example)", "{italic a}"],
		["![a](data:image/png;base64,AAAA)", "a"],
		["[a]([url](//c3.example/))", "a"],
		["[a](javascript:alert(1))", "a"],
		["[a](JaVaScRiPt:alert(1))", "a"],
		["[a](javascript:alert('https://c3.example/'))", "a"],
		["[a](javascript&#58;alert(1))", "a"],
		["[a](&#106;avascript:alert(1))", "a"],
		["[a](javascript&colon;alert(1))", "a"],
		["[a](javascript%3Aalert(1))", "a"],
		["[a](vbscript:msgbox(1))", "a"],
		["[a](data:text/html;base64,PHNjcmlwdD4=)", "a"],
		["[a](<javascript:alert(1)>)", "a"],
		["[a](java\tscript:alert(1))", "[a](java\tscript:alert(1))"],
		["[a](java\nscript:alert(1))", "[a](java\nscript:alert(1))"],
		["[a]( javascript:alert(1))", "[a]( javascript:alert(1))"],
		["[a](\u0001javascript:alert(1))", "[a](\u0001javascript:alert(1))"],
		[
			"[a](https://c3\u0000.example)",
			"[a]({link https://c3 https://c3}\u0000.example)",
		],
		["<javascript:alert(1)>", "<javascript:alert(1)>"],
	])("%p is no link", (text, expected) => {
		expect(read(text)).toEqual([expected]);
	});
});

describe("text that shows nothing", () => {
	test.each([
		"\u200b",
		"\u2800",
		"\u00ad\u2060\ufeff",
		"\u3164",
		"\u0007",
		"**\u200b** `\u2800`",
	])("%j is no label for a link", (label) => {
		expect(read(`[${label}](${C3})`)).toEqual([`{link ${C3} ${C3}}`]);
	});

	test("one visible character is a label", () => {
		expect(read(`[\u200b!](${C3})`)).toEqual([`{link ${C3} \u200b!}`]);
		expect(read(`[\u2801](${C3})`)).toEqual([`{link ${C3} \u2801}`]);
	});

	test.each([
		["[](x)", []],
		["a\n\n\u200b\n\nb", ["a", "b"]],
		["# [](x)", []],
		[
			"# a\n### [](x)\n#### b\n# \u200b\n## c",
			["heading 1: a", "heading 2: b", "heading 2: c"],
		],
		["- [](x)", []],
		["- a\n- [](x)\n- b", ["ul: [- a] [- b]"]],
		["1. a\n2. \u2800\n3. b", ["ol: [1 a] [3 b]"]],
		["- [](x)\n  - a", ["ul: [-  ul: [- a]]"]],
		["- [](x)\n  - [](x)", []],
		[">", []],
		["```\n \n```\na", ["a"]],
		["> ```\n> ```", []],
		["> [](x)\n>\n> # \u200b", []],
		["> a\n> - [](x)", ["quote: a"]],
	])("%j reads as %j", (text, expected) => {
		expect(read(text)).toEqual(expected);
	});
});

describe("blocks", () => {
	test.each([
		["# a", ["heading 1: a"]],
		["  ##   **a** b  ", ["heading 1: {bold a} b"]],
		["###### a\n####### b", ["heading 1: a", "####### b"]],
		["#", ["#"]],
		["a\n# b\nc", ["a", "heading 1: b", "c"]],
		[
			"### a\n# b\n### c\n## d\n## d\n### e\n#### f",
			[
				"heading 1: a",
				"heading 1: b",
				"heading 2: c",
				"heading 2: d",
				"heading 2: d",
				"heading 3: e",
				"heading 4: f",
			],
		],
		[
			"# a\n> ### b\n\n## c",
			["heading 1: a", "quote: heading 2: b", "heading 2: c"],
		],
		["---", ["rule"]],
		["a\n---\nb", ["a", "rule", "b"]],
		[" * * * \n___", ["rule", "rule"]],
		["-----", ["rule"]],
		["--", ["--"]],
		["--- a", ["--- a"]],
		["a ---", ["a ---"]],
		["> a\n>   b\n>   > c\n> >\n\n>\nd", ["quote: a\nb\nc", "d"]],
		["> >18 only", ["quote: >18 only"]],
		["- a\n>18 only", ["ul: [- a\n>18 only]"]],
		["a\n> b\nc", ["a", "quote: b", "c"]],
		["  > - a\n  > - b", ["quote: ul: [- a] [- b]"]],
	])("%p reads as %j", (text, expected) => {
		expect(read(text)).toEqual(expected);
	});

	test.each([
		["```\n**a**\n\n  # b\n```\nc", ["code: **a**\n\n  # b", "c"]],
		["a\n  ```js\nb\n  ````\nc", ["a", "code: b", "c"]],
		["````\n```\na\n````", ["code: ```\na"]],
		["```\n```js\n```", ["code: ```js"]],
		["~~~\n```\n~~~", ["code: ```"]],
		["```\na\nb", ["code: a\nb"]],
		["```a``` b", ["{code a} b"]],
		["a ```", ["a ```"]],
		["``\na", ["``\na"]],
	])("%p has a code block", (text, expected) => {
		expect(read(text)).toEqual(expected);
	});

	test.each([
		["- a\n* b\n+ c", ["ul: [- a] [- b] [- c]"]],
		["1. a\n2) b", ["ol: [1 a] [2 b]"]],
		["12. a", ["ol: [12 a]"]],
		["1234567890. a", ["1234567890. a"]],
		["0. a", ["ol: [0 a]"]],
		["1.a", ["1.a"]],
		["-  **a**", ["ul: [- {bold a}]"]],
		["a\n- b", ["a", "ul: [- b]"]],
		["a\n1. b", ["a", "ol: [1 b]"]],
		["a\n10. b", ["a\n10. b"]],
		["a\n\n10. b", ["a", "ol: [10 b]"]],
		["27. a\n29. b\n29) c", ["ol: [27 a] [29 b] [29 c]"]],
		["- a\n1. b", ["ul: [- a]", "ol: [1 b]"]],
		["- a\n\n\n- b", ["ul: [- a] [- b]"]],
		["- a\nb\n  c", ["ul: [- a\nb\nc]"]],
		["- a\n\n  b\nc", ["ul: [- a\n\nb\nc]"]],
		["- a\n\nb", ["ul: [- a]", "b"]],
		["- a\n\n b", ["ul: [- a]", "b"]],
		["- a\n\n- b\nc", ["ul: [- a] [- b\nc]"]],
		["- a\n\n  b\n\nc", ["ul: [- a\n\nb]", "c"]],
		["- a\n# b\n- c", ["ul: [- a]", "heading 1: b", "ul: [- c]"]],
		["- a\n---", ["ul: [- a]", "rule"]],
	])("%p has a list", (text, expected) => {
		expect(read(text)).toEqual(expected);
	});

	test.each([
		["- a\n  - b\n  - c\n- d", ["ul: [- a ul: [- b] [- c]] [- d]"]],
		["- a\n - b", ["ul: [- a] [- b]"]],
		["- a\n\t- b", ["ul: [- a ul: [- b]]"]],
		["  - a\n  - b\n- c\n    - d", ["ul: [- a] [- b] [- c ul: [- d]]"]],
		[
			"1. a\n   - b\n   1. c\n   2. d\n2. e",
			["ol: [1 a ul: [- b] ol: [1 c] [2 d]] [2 e]"],
		],
		["- a\n  - b\n    - c\n      - d", ["ul: [- a ul: [- b] [- c] [- d]]"]],
		["- a\n  - b\n    c\n\n    d", ["ul: [- a ul: [- b\nc\n\nd]]"]],
	])("%p has a list in a list", (text, expected) => {
		expect(read(text)).toEqual(expected);
	});
});

describe("tables", () => {
	const LINE = "|---|---|";

	test.each([
		["| a | b |\n| --- | --- |\n| c | d |", "left left: [a; b] [c; d]"],
		["a | b\n--- | ---\nc | d", "left left: [a; b] [c; d]"],
		["| a | b\n--- | --- |\nc | d |", "left left: [a; b] [c; d]"],
		["|a|b|\n|-|-|\n|c|d|", "left left: [a; b] [c; d]"],
		["  | a | b |  \r\n |---|---| \r\n\t| c | d |", "left left: [a; b] [c; d]"],
		["a | b | c\n:-- | :-: | --:", "left center right: [a; b; c]"],
		["|a|b|c|\n|:--|:---:|--:|", "left center right: [a; b; c]"],
		["|  a|b  |\n|  :-:  |  -:  |", "center right: [a; b]"],
		["| a |\n| --- |\n| b |", "left: [a] [b]"],
		["a |\n--- |\nb", "left: [a] [b]"],
		["| a\n:-:", "center: [a]"],
		[`| a | b |\n${LINE}\n| c |\nd`, "left left: [a; b] [c] [d]"],
		[`| a | b |\n${LINE}\n| c | d | e |`, "left left: [a; b] [c; d | e]"],
		[
			"|a|b|\n|-|-|\n|c|d|secret room 5|",
			"left left: [a; b] [c; d|secret room 5]",
		],
		[
			`| a | b |\n${LINE}\n| c | d | e |  | f`,
			"left left: [a; b] [c; d | e |  | f]",
		],
		[`| a | b |\n${LINE}\n| c | d | |  |`, "left left: [a; b] [c; d]"],
		[
			`| a | b |\n${LINE}\n| c | \`d|e\\|f\` |`,
			"left left: [a; b] [c; {code d|e|f}]",
		],
		["| a |\n|---|\n| **b** | c", "left: [a] [{bold b} | c]"],
		[`| a | |\n${LINE}\n| | b |\n||`, "left left: [a; ] [; b] []"],
		[`| | |\n${LINE}\n| a | \u200b |`, "left left: [; ] [a; ]"],
		[
			`a \\| b | c \\|\n${LINE}\n\\| d | \\|\\|`,
			"left left: [a | b; c |] [| d; ||]",
		],
		[
			`| \`a|b\` |\n${LINE}\n| \`c\\|d\` | e |`,
			"left left: [`a; b`] [{code c|d}; e]",
		],
		[
			`| **a** | *b* |\n${LINE}\n| [c](${C3}) | ${C3} |`,
			`left left: [{bold a}; {italic b}] [{link ${C3} c}; {link ${C3} ${C3}}]`,
		],
		[`| **a | b** |\n${LINE}`, "left left: [**a; b**]"],
		["| - |\n| - |\n| - |", "left: [-] [-]"],
	])("%j is a table", (text, expected) => {
		expect(read(text)).toEqual([`table ${expected}`]);
	});

	const TABLE = `| a | b |\n${LINE}\n| c | d |`;
	const READ = "table left left: [a; b] [c; d]";

	test.each([
		[`x\n\n${TABLE}\n\ny`, ["x", READ, "y"]],
		[`x\ny\n${TABLE}`, ["x\ny", READ]],
		[`${TABLE}\n\n${TABLE}`, [READ, READ]],
		[`# x\n${TABLE}\n# y`, ["heading 1: x", READ, "heading 1: y"]],
		[`- x\n\n${TABLE}\n- y`, ["ul: [- x]", READ, "ul: [- y]"]],
		[`${TABLE}\n10. y`, [READ, "ol: [10 y]"]],
		[`${TABLE}\n---`, [READ, "rule"]],
		[`${TABLE}\n> y`, [READ, "quote: y"]],
		[`${TABLE}\n\`\`\`\ny`, [READ, "code: y"]],
		[`> ${TABLE.replaceAll("\n", "\n> ")}\ny`, [`quote: ${READ}`, "y"]],
		["| [](x) |\n|---|\n| \u2800 |\n\ny", ["y"]],
	])("%j has a table among other blocks", (text, expected) => {
		expect(read(text)).toEqual(expected);
	});

	test.each([
		"| a | b |",
		"a | b\nc | d",
		"|---|---|",
		"|---|---|\n\na | b",
		"| a | b |\n\n|---|---|",
		"| a | b |\n|---|",
		"| a |\n|---|---|\n| b | c |",
		"a \\| b\n--- | ---",
		"a \\| b\n|---|",
		"See you there\n:-|",
		"See you there\n-:",
		"a\n| --- |\nb",
		"a\n:-:",
		"a | b\n--- | -x-",
		"a | b\n--- | :",
		"a | b\n--- | - -",
		"a | b\n--- | ::--",
		"a | b\nx--- | ---",
		"a | b\n--- | ---x",
		"a\n--",
		"| a |\n--",
		"x\n10. a | b\n--- | ---",
	])("%j is no table", (text) => {
		expect(read(text)).toEqual(text.replaceAll("\\|", "|").split("\n\n"));
	});

	const grid = (columns: number, rows: number, row = "a|".repeat(columns)) =>
		[
			"a|".repeat(columns),
			"-|".repeat(columns),
			...new Array<string>(rows).fill(row),
		].join("\n");

	const tablesIn = (blocks: Block[]): Extract<Block, { kind: "table" }>[] =>
		blocks.flatMap((block) => {
			if (block.kind === "quote") return tablesIn(block.blocks);
			return block.kind === "table" ? [block] : [];
		});

	// As many as a browser lays out: a short row is as wide as the others.
	const sizeOf = (text: string): number =>
		tablesIn(readMarkdown(text))
			.map(({ aligns, rows }) => aligns.length * (rows.length + 1))
			.reduce((sum, size) => sum + size, 0);

	test("has at most 100 columns", () => {
		expect(sizeOf(grid(100, 3))).toBe(400);
		const wide = grid(101, 3);
		expect(readMarkdown(wide)).toEqual([
			{ kind: "paragraph", children: [wide] },
		]);
	});

	test.each([
		["many columns", grid(5000, 5000, "a"), 0],
		["short rows below 100 columns", grid(100, 50_000, "a"), 10_000],
		["short rows below 3 columns", grid(3, 50_000, "a"), 9999],
		["many tables", `${grid(100, 1, "a")}\n\n`.repeat(250), 10_000],
		["many tables of one column", "|a\n-|\n\n".repeat(14_000), 10_000],
		[
			"tables in quotes",
			`> ${grid(100, 60, "a").replaceAll("\n", "\n> ")}\n\n`.repeat(9),
			10_000,
		],
	])("lays out at most 10,000 cells for %s", (_, text, size) => {
		expect(sizeOf(text)).toBe(size);
		expect(plainText(text).match(/a/g)).toHaveLength(
			text.match(/a/g)?.length ?? 0,
		);
	});

	test("the rows beyond 10,000 cells stay text", () => {
		const [table, rest, ...others] = readMarkdown(grid(100, 101, "b|c"));
		expect(table).toHaveProperty("rows.length", 99);
		expect(rest).toEqual({ kind: "paragraph", children: ["b|c\nb|c"] });
		expect(others).toEqual([]);
	});

	test.each([
		["a | b\n- | -", ["a | b", "ul: [- | -]"]],
		[`- x\n${TABLE}`, [`ul: [- x\n${TABLE}]`]],
		[`\`\`\`\n${TABLE}\n\`\`\``, [`code: ${TABLE}`]],
		["`a | b`\nc", ["{code a | b}\nc"]],
	])("%j keeps its pipes", (text, expected) => {
		expect(read(text)).toEqual(expected);
	});
});

describe("plain text", () => {
	test.each([
		[
			"x\n| **a** | b |\n|---|:-:|\n| | [c](/d) |\n| | |\n| e\\|f |\n\ny",
			"x\n\na b\nc\ne|f\n\ny",
		],
		["**bold** and *italic*", "bold and italic"],
		[`[text](${C3})`, "text"],
		[`![alt](${C3})`, "alt"],
		["# a\n\n---\n\nb `c`", "a\n\nb c"],
		["- a\n  1. b\n- **c**", "a\n1. b\nc"],
		["24. Dezember, 20 Uhr", "24. Dezember, 20 Uhr"],
		["27. a\n29. b\n0. c", "27. a\n29. b\n0. c"],
		["> a\n>\n> - b\n\n```\n# c\n```", "a\n\nb\n\n# c"],
		["---\n***", ""],
	])("%p gives %p", (text, expected) => {
		expect(plainText(text)).toBe(expected);
	});
});

describe("hostile texts", () => {
	const LENGTH = 100_000;

	const depthOf = (value: unknown): number =>
		value !== null && typeof value === "object"
			? 1 + Math.max(0, ...Object.values(value).map(depthOf))
			: 0;

	test.each([
		"**a ",
		"_*[",
		"`a ``b ",
		"[a](",
		'[a](https://c3.example "',
		"![",
		"> ",
		"  - a\n",
		"```js\n",
		"https://c3.example/(",
		".",
		" ",
	])("reads 100,000 characters of %p", (unit) => {
		const text = `[a](${C3}${unit.repeat(LENGTH / unit.length)}*`;
		expect(depthOf(readMarkdown(text).slice(0, 100))).toBeLessThan(60);
	});

	test.each([
		["tildes", `${"~".repeat(LENGTH)}\``],
		["backticks", `${"`".repeat(LENGTH)}a\``],
		["rule marks", `${"- ".repeat(LENGTH / 2)}a`],
		["quote marks", `${"> ".repeat(LENGTH / 2)}a`],
		["spaces after a rule mark", `-${" ".repeat(LENGTH)}a-`],
		["brackets in an address", `[a](${C3}${"(a)".repeat(LENGTH / 3)}`],
		["spaces after an address", `[a](${C3}${" ".repeat(LENGTH)}a`],
		["pipes", "|".repeat(LENGTH)],
		["escaped pipes", "\\|".repeat(LENGTH / 2)],
		["pipes in a table's first row", `${"|".repeat(LENGTH)}\n|-|`],
		["pipes in a table's later row", `|a\n|-|\n${"|".repeat(LENGTH)}`],
		[
			"empty cells after a table's last column",
			`|a\n|-|\n${"|".repeat(LENGTH)}b`,
		],
		["dashes below a table's first row", `|a\n|${"-".repeat(LENGTH)}a`],
		["columns", `|a\n${"|-".repeat(LENGTH / 2)}a`],
		["spaces between columns", `|a\n|-${" ".repeat(LENGTH)}a`],
		[
			"columns above many short rows",
			`${"|".repeat(LENGTH / 4)}|\n${"|-".repeat(LENGTH / 4)}|\n${"a\n".repeat(LENGTH / 8)}`,
		],
		["lines that could each start a table", "|a\n|-|-|\n".repeat(LENGTH / 9)],
	])("reads a line of %s in good time", (_, text) => {
		for (const read of [readMarkdown, plainText]) {
			const start = performance.now();
			read(text);
			expect(performance.now() - start).toBeLessThan(1000);
		}
	});

	// This takes seconds of CPU time in a mutation run, for every mutant, and would come close to that run's limit.
	const inMutant = process.env.__STRYKER_ACTIVE_MUTANT__ !== undefined;
	test.skipIf(inMutant).each([
		["lists", "- a\n1. b\n", ""],
		["marks in a label", "`a`", "](x)"],
	])(
		"reads 3,000,000 characters of %s",
		(_, unit, end) => {
			const text = `[${unit.repeat(3_000_000 / unit.length)}${end}`;
			// The helper reads the text with the parser first.
			expect(() => plainText(text)).not.toThrow();
		},
		30_000,
	);

	test("keeps the eight innermost open marks", () => {
		const text = `${"*a ".repeat(10)}${"b* ".repeat(10)}`.trim();
		expect(read(text)[0]).toStartWith("*a *a {italic a {italic a");
		const links = `${"[a ".repeat(10)}${`](${C3})`.repeat(10)}`;
		expect(read(links)[0]).toStartWith("[a [a {link");
	});
});
