import type { SessionType } from "../../core/types";

interface CitizenProps {
	type: SessionType;
	size: number;
	over?: boolean;
	label?: string;
}

export function Citizen(_props: CitizenProps) {
	return null;
}
