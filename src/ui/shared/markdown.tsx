import { createElement } from "preact";
import { type Block, type Inline, readMarkdown } from "../../core/markdown";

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
		case "list": {
			const items = block.items.map(({ children, lists }) =>
				createElement(
					"li",
					null,
					<Inlines nodes={children} />,
					<Blocks blocks={lists} />,
				),
			);
			return block.start === null ? (
				<ul>{items}</ul>
			) : (
				<ol start={block.start}>{items}</ol>
			);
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
