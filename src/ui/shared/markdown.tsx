import { createElement } from "preact";
import {
	type Align,
	type Block,
	type Inline,
	readMarkdown,
} from "../../core/markdown";

const TAGS = { bold: "strong", italic: "em", struck: "s" } as const;

// The session's title is the h2 right above the text, so the first heading in the text is an h3.
const LEVELS = ["h3", "h4", "h5", "h6"] as const;

function InlineNode({ node }: { node: Inline }) {
	if (typeof node === "string") return node;
	if (node.kind === "code") return <code>{node.text}</code>;
	const children = <Inlines nodes={node.children} />;
	if (node.kind !== "link") {
		const Tag = TAGS[node.kind];
		return <Tag>{children}</Tag>;
	}
	return (
		<a href={node.href} target="_blank" rel="noopener noreferrer">
			{children}
		</a>
	);
}

function Inlines({ nodes }: { nodes: Inline[] }) {
	return nodes.map((node) => createElement(InlineNode, { node }));
}

interface RowProps {
	cells: Inline[][];
	aligns: Align[];
	isHead: boolean;
}

function Row({ cells, aligns, isHead }: RowProps) {
	const missing = aligns.length - cells.length;
	return (
		<tr>
			{cells.map((nodes, index) => {
				const attributes = { class: `is-${aligns[index]}` };
				const children = <Inlines nodes={nodes} />;
				// A header without words names nothing, so it is an ordinary cell.
				return isHead && nodes.length > 0
					? createElement("th", { ...attributes, scope: "col" }, children)
					: createElement("td", attributes, children);
			})}
			{/* One wide cell, because a cell for each missing one could be far more cells than the text has characters. */}
			{missing > 0 ? <td colSpan={missing} /> : null}
		</tr>
	);
}

function BlockNode({ block }: { block: Block }) {
	switch (block.kind) {
		case "paragraph":
			return (
				<p>
					<Inlines nodes={block.children} />
				</p>
			);
		case "heading": {
			const Tag = LEVELS[block.depth - 1] ?? "h6";
			return (
				<Tag>
					<Inlines nodes={block.children} />
				</Tag>
			);
		}
		case "code":
			return (
				<pre>
					<code>{block.text}</code>
				</pre>
			);
		case "rule":
			return <hr />;
		case "quote":
			return (
				<blockquote>
					<Blocks blocks={block.blocks} />
				</blockquote>
			);
		case "table": {
			const { aligns, head, rows } = block;
			return (
				// Not a landmark, because one text can hold several tables.
				// biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls
				<div
					class="markdown__table thin-scrollbar"
					role="group"
					aria-label="Table"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: a wide table scrolls, which needs the focus
					tabIndex={0}
				>
					<table>
						<thead>
							<Row cells={head} aligns={aligns} isHead />
						</thead>
						{rows.length > 0 ? (
							<tbody>
								{rows.map((cells) =>
									createElement(Row, { cells, aligns, isHead: false }),
								)}
							</tbody>
						) : null}
					</table>
				</div>
			);
		}
		case "list": {
			const items = block.items.map(({ number, children, lists }) =>
				createElement(
					"li",
					number === null ? null : { value: number },
					<Inlines nodes={children} />,
					<Blocks blocks={lists} />,
				),
			);
			return block.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
		}
	}
}

function Blocks({ blocks }: { blocks: Block[] }) {
	return blocks.map((block) => createElement(BlockNode, { block }));
}

export function Markdown({ text }: { text: string }) {
	return (
		<div class="markdown">
			<Blocks blocks={readMarkdown(text)} />
		</div>
	);
}
