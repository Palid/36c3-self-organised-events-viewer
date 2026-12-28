import { isWebAddress, linkAddress } from "./web-address";

export type Inline =
	| string
	| { kind: "code"; text: string }
	| { kind: "bold" | "italic" | "struck"; children: Inline[] }
	| { kind: "link"; href: string; children: Inline[] };

interface List {
	kind: "list";
	ordered: boolean;
	items: { number: number | null; children: Inline[]; lists: List[] }[];
}

export type Align = "left" | "center" | "right";

export type Block =
	| { kind: "paragraph"; children: Inline[] }
	| { kind: "heading"; depth: number; children: Inline[] }
	| { kind: "code"; text: string }
	| { kind: "quote"; blocks: Block[] }
	| { kind: "rule" }
	| { kind: "table"; aligns: Align[]; head: Inline[][]; rows: Inline[][][] }
	| List;

interface Run {
	kind: "run";
	mark: string;
	count: number;
	opens: boolean;
	closes: boolean;
}

// Anyone can write a session, so every loop here takes time in proportion to the text, and open marks beyond this number stay text.
const MOST_OPEN = 8;

// A browser lays out every row across every column, however short the row is, so a small text could keep it busy for seconds.
const MOST_COLUMNS = 100;
// For all tables of a text together. What comes after them stays text.
const MOST_CELLS = 10_000;

const TOKEN =
	/\\([!-/:-@[-`{-~\n])|(`+)([^`]+)\2(?!`)|`+|!?\[|\]|<(https?:[^\s<>]+)>|(?<![\p{L}\p{N}])(https?:\/\/[^\s\p{Cc}<>()[\]"`]*(?:\([^\s\p{Cc}<>()[\]"`]*\)[^\s\p{Cc}<>()[\]"`]*)*)|\*+|_+|~+/giu;

// The hub's editor writes [text]([url](address)) for some links.
const TARGET =
	/\((?:\[url\]\(([^\s\p{Cc}<>()]+)\)|<?([^\s\p{Cc}<>()]*(?:\([^\s\p{Cc}<>()]*\)[^\s\p{Cc}<>()]*)*)>?)(?:\s+(?:"[^"]*"|'[^']*'))?\)/uy;

const AFTER_ADDRESS = ".,;:!?'’“”*_~";

const textOf = (nodes: Inline[]): string =>
	nodes
		.map((node) => {
			if (typeof node === "string") return node;
			return node.kind === "code" ? node.text : textOf(node.children);
		})
		.join("");

// The blank Braille pattern takes up space and shows nothing.
const isVisible = (nodes: Inline[]): boolean =>
	/[^\s\p{Cc}\p{Default_Ignorable_Code_Point}\u2800]/u.test(textOf(nodes));

const withoutLinks = (nodes: Inline[]): Inline[] =>
	nodes.flatMap((node): Inline[] => {
		if (typeof node === "string" || node.kind === "code") return [node];
		const children = withoutLinks(node.children);
		return node.kind === "link" ? children : [{ ...node, children }];
	});

const isRun = (part: Inline | Run): part is Run => (part as Run).kind === "run";

const runAt = (text: string, from: number, found: string): Run => {
	const before = text[from - 1] ?? "";
	const after = text[from + found.length] ?? "";
	const inWord = /[\p{L}\p{N}]/u;
	const mark = found.charAt(0);
	// "Hacker*innen" and "snake_case" are words, not emphasis.
	const strict = mark === "_" || found === "*";
	return {
		kind: "run",
		mark,
		count: found.length,
		opens: strict
			? /\S/.test(after) && !inWord.test(before)
			: /\S/.test(after) || before === "",
		closes: strict
			? /\S/.test(before) && !inWord.test(after)
			: /\S/.test(before) || !inWord.test(after),
	};
};

const emphasise = (parts: (Inline | Run)[]): Inline[] => {
	const out: Inline[] = [];
	// Stryker disable next-line ArrayDeclaration: an entry without a mark matches nothing
	let open: { mark: string; count: number; at: number }[] = [];
	for (const part of parts) {
		if (!isRun(part)) {
			out.push(part);
			continue;
		}
		const { mark } = part;
		let { count } = part;
		while (part.closes && count > 0) {
			const index = open.findLastIndex(
				(o) =>
					o.mark === mark &&
					(o.count === count || o.count === 3 || count === 3),
			);
			const opener = open[index];
			if (!opener) break;
			const size = Math.min(opener.count, count, 2);
			const children = out.splice(opener.at + 1);
			opener.count -= size;
			count -= size;
			out[opener.at] = mark.repeat(opener.count);
			open = open.slice(0, opener.count > 0 ? index + 1 : index);
			const kind = mark === "~" ? "struck" : size === 2 ? "bold" : "italic";
			out.push({ kind, children });
		}
		if (count === 0) continue;
		out.push(mark.repeat(count));
		if (!part.opens) continue;
		open.push({ mark, count, at: out.length - 1 });
		open = open.slice(-MOST_OPEN);
	}
	return out;
};

const linkTo = (href: string, label: Inline[]): Inline => ({
	kind: "link",
	href,
	children: isVisible(label) ? withoutLinks(label) : [href],
});

const readInline = (text: string): Inline[] => {
	const parts: (Inline | Run)[] = [];
	let brackets: number[] = [];
	let at = 0;
	while (true) {
		TOKEN.lastIndex = at;
		const match = TOKEN.exec(text);
		if (!match) break;
		const [found, escaped, , code, bracketed, bare] = match;
		parts.push(text.slice(at, match.index));
		at = TOKEN.lastIndex;
		if (escaped) {
			parts.push(escaped);
		} else if (code) {
			parts.push({ kind: "code", text: code });
		} else if (found.endsWith("[")) {
			brackets = [...brackets, parts.length].slice(-MOST_OPEN);
			parts.push(found);
		} else if (found === "]") {
			TARGET.lastIndex = at;
			const opener = brackets.pop();
			const target = TARGET.exec(text);
			if (opener === undefined || !target) {
				parts.push(found);
				continue;
			}
			at = TARGET.lastIndex;
			const label = emphasise(parts.splice(opener).slice(1));
			const href = linkAddress(target.slice(1).join(""));
			// A call with too many arguments throws, so long lists of nodes are added one by one.
			for (const node of href ? [linkTo(href, label)] : label) parts.push(node);
		} else if (bracketed) {
			parts.push(isWebAddress(bracketed) ? linkTo(bracketed, []) : found);
		} else if (bare) {
			let end = bare.length;
			while (AFTER_ADDRESS.includes(bare.charAt(end - 1))) end--;
			const href = bare.slice(0, end);
			parts.push(isWebAddress(href) ? linkTo(href, []) : href);
			at = match.index + end;
		} else if (/^(?:[*_]{1,3}|~~)$/.test(found)) {
			parts.push(runAt(text, match.index, found));
		} else {
			parts.push(found);
		}
	}
	parts.push(text.slice(at));
	return emphasise(parts);
};

// Without the lookahead, a long line of tildes takes time in proportion to the square of its length.
const FENCE = /^(`{3,}|~{3,}(?!~))[^`]*$/;
const HEADING = /^(#{1,6})\s+/;
const RULE = /^([-*_])(?:\s*\1){2,}$/;
// ">18 only" is a comparison, not a quote.
const QUOTE = /^(?:>(?:\s+|$))+/;
const ITEM = /^(?:[-*+]|(\d{1,9})[.)])\s+/;
// Dashes alone are a line below a heading in Markdown, so a table's second line needs a pipe or a colon.
const DELIMITER = /^(?=.*[|:])\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/;

const startsOther = (line: string): boolean =>
	[FENCE, HEADING, RULE, QUOTE].some((start) => start.test(line));

// A line in a paragraph can begin with a year or a date, so only a 1 starts a list there.
const endsParagraph = (line: string): boolean => {
	if (line === "" || startsOther(line)) return true;
	const item = ITEM.exec(line);
	return item !== null && Number(item[1] ?? 1) === 1;
};

// As on GitHub, a pipe splits a cell even inside code, unless a backslash is before it.
const PIPE = /(?<!\\)\|/;

const cellsOf = (row: string): string[] =>
	row
		.replace(/^\|/, "")
		.replace(/(?<!\\)\|$/, "")
		.split(PIPE);

const alignOf = (cell: string): Align => {
	const mark = cell.trim();
	if (!mark.endsWith(":")) return "left";
	return mark.startsWith(":") ? "center" : "right";
};

const readCell = (cell: string): Inline[] => {
	const nodes = readInline(cell.trim().replaceAll("\\|", "|"));
	return isVisible(nodes) ? nodes : [];
};

// GitHub drops the cells beyond the last column, but no word of a host may get lost.
const readRow = (row: string, columns: number): Inline[][] => {
	const all = cellsOf(row);
	const filled = all.findLastIndex((cell) => cell.trim() !== "") + 1;
	const cells = all.slice(0, Math.max(columns, filled));
	const last = cells.splice(columns - 1);
	if (last.length > 0) cells.push(last.join("|"));
	return cells.map(readCell);
};

interface Line {
	raw: string;
	text: string;
	indent: number;
}

const readLine = (raw: string): Line => ({
	raw,
	text: raw.trim(),
	indent: raw
		.slice(0, raw.length - raw.trimStart().length)
		.replaceAll("\t", "    ").length,
});

interface Entry {
	number: number | null;
	text: string;
	nested: Entry[];
}

const listsOf = (entries: Entry[]): List[] => {
	const lists: List[] = [];
	for (const { number, text, nested } of entries) {
		const ordered = number !== null;
		const item = { number, children: readInline(text), lists: listsOf(nested) };
		if (!isVisible(item.children) && item.lists.length === 0) continue;
		const last = lists.at(-1);
		if (last?.ordered === ordered) {
			last.items.push(item);
		} else lists.push({ kind: "list", ordered, items: [item] });
	}
	return lists;
};

const readBlocks = (
	lines: Line[],
	headings: number[],
	room: { cells: number },
): Block[] => {
	const blocks: Block[] = [];
	let at = 0;
	const takeWhile = (wanted: (text: string) => boolean): Line[] => {
		const from = at;
		for (let line = lines[at]; line && wanted(line.text); line = lines[at])
			at++;
		return lines.slice(from, at);
	};

	const tableColumns = (header: string): Align[] | null => {
		const next = lines[at + 1];
		if (!next || !DELIMITER.test(next.text)) return null;
		if (!PIPE.test(header)) return null;
		if (ITEM.test(header) || ITEM.test(next.text)) return null;
		const marks = cellsOf(next.text);
		if (marks.length > Math.min(MOST_COLUMNS, room.cells)) return null;
		return cellsOf(header).length === marks.length ? marks.map(alignOf) : null;
	};

	const takeEntries = (outer: number): Entry[] => {
		const entries: Entry[] = [];
		let current: Entry | undefined;
		for (let line = lines[at]; line; line = lines[++at]) {
			const { text, indent } = line;
			if (text === "") continue;
			if (startsOther(text)) break;
			const inner = indent > outer + 1;
			const item = ITEM.exec(text);
			if (item) {
				current = {
					number: item[1] === undefined ? null : Number(item[1]),
					text: text.replace(ITEM, ""),
					nested: [],
				};
				const parent = inner ? entries.at(-1) : undefined;
				(parent?.nested ?? entries).push(current);
				continue;
			}
			// Stryker disable next-line OptionalChaining: the first line of a list is an entry, so there is always a line before this one
			const afterGap = lines[at - 1]?.text === "";
			if (!current || (afterGap && !inner)) break;
			current.text += `${afterGap ? "\n\n" : "\n"}${text}`;
		}
		return entries;
	};

	for (let line = lines[at]; line; line = lines[at]) {
		const { text, indent } = line;
		const fence = FENCE.exec(text)?.[1];
		const marks = HEADING.exec(text)?.[1];
		const aligns = tableColumns(text);
		if (text === "") {
			at++;
		} else if (fence) {
			at++;
			const code = takeWhile(
				(l) =>
					l.length < fence.length || l !== fence.charAt(0).repeat(l.length),
			);
			at++;
			const kept = code.map((l) => l.raw).join("\n");
			if (isVisible([kept])) blocks.push({ kind: "code", text: kept });
		} else if (marks) {
			at++;
			const children = readInline(text.replace(HEADING, ""));
			if (!isVisible(children)) continue;
			while ((headings.at(-1) ?? 0) >= marks.length) headings.pop();
			headings.push(marks.length);
			blocks.push({ kind: "heading", depth: headings.length, children });
		} else if (RULE.test(text)) {
			at++;
			blocks.push({ kind: "rule" });
		} else if (QUOTE.test(text)) {
			const quoted = takeWhile((l) => QUOTE.test(l)).map((l) =>
				readLine(l.text.replace(QUOTE, "")),
			);
			const inner = readBlocks(quoted, headings, room);
			if (inner.length > 0) blocks.push({ kind: "quote", blocks: inner });
		} else if (ITEM.test(text)) {
			for (const list of listsOf(takeEntries(indent))) blocks.push(list);
		} else if (aligns) {
			const columns = aligns.length;
			const end = at + 1 + Math.floor(room.cells / columns);
			at += 2;
			const rows = takeWhile(
				(l) => at < end && l !== "" && !startsOther(l) && !ITEM.test(l),
			).map((l) => readRow(l.text, columns));
			room.cells -= columns * (rows.length + 1);
			const head = readRow(text, columns);
			if ([head, ...rows].flat(2).length > 0)
				blocks.push({ kind: "table", aligns, head, rows });
		} else {
			at++;
			const rest = takeWhile((l) => !endsParagraph(l) && !tableColumns(l)).map(
				(l) => l.text,
			);
			const children = readInline([text, ...rest].join("\n"));
			if (isVisible(children)) blocks.push({ kind: "paragraph", children });
		}
	}
	return blocks;
};

export const readMarkdown = (text: string): Block[] =>
	readBlocks(text.split(/\r\n?|\n/).map(readLine), [], { cells: MOST_CELLS });

const plainList = ({ items }: List): string =>
	items
		.flatMap(({ number, children, lists }) => [
			`${number === null ? "" : `${number}. `}${textOf(children)}`,
			...lists.map(plainList),
		])
		.join("\n");

const plainBlocks = (blocks: Block[]): string =>
	blocks
		.map((block) => {
			switch (block.kind) {
				case "rule":
					return "";
				case "code":
					return block.text;
				case "quote":
					return plainBlocks(block.blocks);
				case "list":
					return plainList(block);
				case "table":
					return [block.head, ...block.rows]
						.map((row) => row.map(textOf).filter(Boolean).join(" "))
						.filter((line) => line !== "")
						.join("\n");
				default:
					return textOf(block.children);
			}
		})
		.filter((text) => text !== "")
		.join("\n\n");

export const plainText = (text: string): string =>
	plainBlocks(readMarkdown(text));
