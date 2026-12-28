import { expect, test } from "bun:test";
import type { ComponentChildren, FunctionComponent, VNode } from "preact";
import { Markdown } from "./markdown";

const markup = (node: ComponentChildren): string => {
	if (Array.isArray(node)) return node.map(markup).join("");
	if (node === null || typeof node !== "object") {
		return String(node ?? "").replaceAll("<", "&lt;");
	}
	const { type, props } = node as VNode<Record<string, unknown>>;
	if (typeof type === "function") {
		return markup((type as FunctionComponent)(props));
	}
	const { children, ...attributes } = props;
	const names = Object.entries(attributes).map(([k, v]) => ` ${k}="${v}"`);
	return `<${type}${names.join("")}>${markup(children as ComponentChildren)}</${type}>`;
};

const render = (text: string) => markup(Markdown({ text }));
const wrapped = (inner: string) => `<div class="markdown">${inner}</div>`;
const link = (href: string, label: string) =>
	`<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const table = (head: string, body = "") =>
	`<div class="markdown__table thin-scrollbar" role="group" aria-label="Table" tabIndex="0"><table><thead>${head}</thead>${body && `<tbody>${body}</tbody>`}</table></div>`;

test.each([
	["One\ntwo\n\nthree", "<p>One\ntwo</p><p>three</p>"],
	[
		"**a** *b* ~~c~~ `d`",
		"<p><strong>a</strong> <em>b</em> <s>c</s> <code>d</code></p>",
	],
	["[a](https://c3.example/)", `<p>${link("https://c3.example/", "a")}</p>`],
	[
		"https://c3.example/",
		`<p>${link("https://c3.example/", "https://c3.example/")}</p>`,
	],
	[
		"![a](https://c3.example/b.png)",
		`<p>${link("https://c3.example/b.png", "a")}</p>`,
	],
	[
		"- a\n  1. b\n- c",
		'<ul><li>a<ol><li value="1">b</li></ol></li><li>c</li></ul>',
	],
	["3. a\n5. b", '<ol><li value="3">a</li><li value="5">b</li></ol>'],
	["> a", "<blockquote><p>a</p></blockquote>"],
	["```\n*a*\n```", "<pre><code>*a*</code></pre>"],
	["***", "<hr></hr>"],
	[
		"a | *b*\n:-: | -:\nc | <b>",
		table(
			'<tr><th class="is-center" scope="col">a</th><th class="is-right" scope="col"><em>b</em></th></tr>',
			'<tr><td class="is-center">c</td><td class="is-right">&lt;b></td></tr>',
		),
	],
	[
		"| | a |\n|---|---|",
		table(
			'<tr><td class="is-left"></td><th class="is-left" scope="col">a</th></tr>',
		),
	],
	[
		"|a|b|c|\n|---|---|---|\n|d|",
		table(
			`<tr>${["a", "b", "c"].map((name) => `<th class="is-left" scope="col">${name}</th>`).join("")}</tr>`,
			'<tr><td class="is-left">d</td><td colSpan="2"></td></tr>',
		),
	],
	["", ""],
])("%p becomes elements", (text, expected) => {
	expect(render(text)).toBe(wrapped(expected));
});

test("headings start below the title and skip no level", () => {
	const text = "## a\n### b\n#### c\n##### d\n###### e\n# f";
	expect(render(text)).toBe(
		wrapped("<h3>a</h3><h4>b</h4><h5>c</h5><h6>d</h6><h6>e</h6><h3>f</h3>"),
	);
});

test.each([
	'<script>alert("a")</script>',
	'<img src="https://c3.example/a.png" onerror="alert(1)">',
	"<b onclick=alert(1)>a</b>",
	"&lt;script&gt;",
])("%p is shown as text", (text) => {
	const tags = render(text).match(/<\/?\w+/g);
	expect(tags?.filter((tag) => !/^<\/?(?:div|p|a)$/.test(tag))).toEqual([]);
});

test.each([
	"[a](javascript:alert(1))",
	"[a](JAVASCRIPT:alert(1))",
	"[a](java\tscript:alert(1))",
	"[a](java&#10;script:alert(1))",
	"[a](&#x6A;avascript&colon;alert(1))",
	"[a](\u0001javascript:alert(1))",
	"[a]([url](javascript:alert(1)))",
	"[[a](javascript:alert(1))](vbscript:b)",
	"![a](data:image/svg+xml;base64,AAAA)",
	"<javascript:alert(1)>",
	"[a](//c3.example/)",
])("%p makes no link and no image", (text) => {
	expect(render(text)).not.toMatch(/<(?:a|img)\b/);
});
