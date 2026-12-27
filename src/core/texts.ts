import { plainText } from "./markdown";
import type { Session } from "./types";

const ONE_LINER = 80;

interface Texts {
	shown: string[];
	more?: string;
}

export const textsOf = ({
	abstract = "",
	description = "",
}: Pick<Session, "abstract" | "description">): Texts => {
	// What counts is what a visitor reads, so the marks and hidden addresses add no length.
	const texts = [abstract, description]
		.map((text) => ({ text, length: plainText(text).length }))
		.filter(({ length }) => length > 0)
		.sort((a, b) => a.length - b.length);
	const [short, long] = texts;
	return short && long && short.length >= ONE_LINER
		? { shown: [short.text], more: long.text }
		: { shown: texts.map(({ text }) => text) };
};

interface PlainTexts {
	first: string;
	all: string;
}

const plainTexts = new WeakMap<Session, PlainTexts>();

// The search asks for every session on every key press.
const plainTextsOf = (s: Session): PlainTexts => {
	const known = plainTexts.get(s);
	if (known) return known;
	const plain = {
		first: plainText(textsOf(s).shown[0] ?? ""),
		all: [s.description ?? "", s.abstract ?? ""].map(plainText).join("\n"),
	};
	plainTexts.set(s, plain);
	return plain;
};

export const firstText = (s: Session): string => plainTextsOf(s).first;

export const searchableText = (s: Session): string => plainTextsOf(s).all;
