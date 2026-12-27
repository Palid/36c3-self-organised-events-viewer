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
	const shown = [abstract, description]
		.filter((text) => text !== "")
		.sort((a, b) => a.length - b.length);
	const [short, long] = shown;
	return short && long && short.length >= ONE_LINER
		? { shown: [short], more: long }
		: { shown };
};

export const firstText = (s: Session): string => textsOf(s).shown[0] ?? "";
