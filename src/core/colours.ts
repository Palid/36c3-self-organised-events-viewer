import type { Session, SessionType } from "./types";

export const TYPE_CLASS: Record<SessionType, string> = {
	official: "type-official",
	assembly: "type-assembly",
	sos: "type-sos",
	other: "type-other",
};

export const TRACK_CLASS: Record<string, string> = {
	"chaos-community-creations": "track-community",
	"art-culture-beauty": "track-art",
	"ethics-society-politics": "track-ethics",
	"security-hacking": "track-security",
	hardware: "track-hardware",
	science: "track-science",
	entertainment: "track-entertainment",
	"dj-set": "track-dj",
	live: "track-live",
};

export const trackClass = (slug: string): string =>
	(Object.hasOwn(TRACK_CLASS, slug) && TRACK_CLASS[slug]) || "";

export const colourClass = (s: Session, byTrack: boolean): string =>
	(byTrack && s.trackSlug && trackClass(s.trackSlug)) || TYPE_CLASS[s.type];
