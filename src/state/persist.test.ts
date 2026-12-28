import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { DEFAULT_FIELDS } from "../core/fields";
import { DEFAULT_FILTERS } from "../core/query";
import type { Settings } from "../core/types";
import { loadSettings, startPersistence } from "./persist";
import { SETTINGS_KEY } from "./settings";
import {
	applySettings,
	currentSettings,
	filters,
	languagesChosen,
	saved,
	setView,
	startWithLanguages,
	toggleLanguage,
	toggleSaved,
	view,
} from "./store";

const START: Settings = {
	version: 1,
	view: "list",
	theme: null,
	fields: DEFAULT_FIELDS,
	filters: DEFAULT_FILTERS,
	languagesChosen: false,
	saved: [],
};
const globals = ["localStorage", "window", "document"].map(
	(name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
);

let stored: Map<string, string>;
let blocked: boolean;
let writes: number;
let page: EventTarget & { visibilityState: string };
let device: EventTarget;

const replace = (name: string, value: unknown) =>
	Object.defineProperty(globalThis, name, { value, configurable: true });
const refuse = () => {
	if (blocked) throw new Error("Storage is blocked");
};

const inStorage = (): Settings =>
	JSON.parse(stored.get(SETTINGS_KEY) ?? "null");
const elsewhere = (parts: Partial<Settings>) =>
	stored.set(SETTINGS_KEY, JSON.stringify({ ...currentSettings(), ...parts }));
const announce = (key: string) =>
	device.dispatchEvent(Object.assign(new Event("storage"), { key }));
const ticked = (en: boolean, de: boolean, other: boolean) => ({
	filters: { ...filters.value, languages: { en, de, other } },
	languagesChosen: true,
});

beforeAll(() => {
	stored = new Map();
	blocked = false;
	writes = 0;
	replace("localStorage", {
		getItem: (key: string) => {
			refuse();
			return stored.get(key) ?? null;
		},
		setItem: (key: string, value: string) => {
			refuse();
			writes++;
			stored.set(key, value);
		},
	});
	page = Object.assign(new EventTarget(), { visibilityState: "visible" });
	replace("document", page);
	device = new EventTarget();
	replace("window", device);
	startPersistence();
});

beforeEach(() => {
	startWithLanguages(["en-US"]);
	applySettings(START);
});

afterEach(() => {
	blocked = false;
	page.visibilityState = "visible";
});

afterAll(() => {
	applySettings(START);
	for (const [name, descriptor] of globals) {
		if (descriptor) Object.defineProperty(globalThis, name, descriptor);
		else Reflect.deleteProperty(globalThis, name);
	}
});

describe("a later visit", () => {
	test("reads back what was stored", () => {
		toggleLanguage("de");
		setView("table");
		const settings = currentSettings();
		applySettings(START);
		stored.set(SETTINGS_KEY, JSON.stringify(settings));
		expect(loadSettings()).toEqual(settings);
	});

	test("follows the browser as long as no language was chosen", () => {
		setView("table");
		startWithLanguages(["de-DE"]);
		expect(loadSettings()).toEqual({
			...START,
			view: "table",
			filters: {
				...START.filters,
				languages: { en: true, de: true, other: true },
			},
		});
	});

	test("starts with the current settings when storage is blocked", () => {
		toggleLanguage("de");
		blocked = true;
		expect(loadSettings()).toEqual(currentSettings());
	});
});

describe("another tab", () => {
	test("brings its languages and saved sessions, and nothing is written back", () => {
		elsewhere({ ...ticked(false, true, true), view: "plan", saved: ["a"] });
		const before = writes;
		announce(SETTINGS_KEY);
		expect(currentSettings()).toEqual({
			...START,
			...ticked(false, true, true),
			saved: ["a"],
		});
		expect(writes).toBe(before);
		expect(inStorage().view).toBe("plan");
	});

	test("keeps its choice of languages when this tab stores something else", () => {
		elsewhere(ticked(true, true, true));
		announce(SETTINGS_KEY);
		toggleSaved("b");
		expect<unknown>(inStorage()).toEqual({
			...START,
			...ticked(true, true, true),
			saved: ["b"],
			overlapColumn: true,
		});
	});

	test("takes this tab back to the browser's languages after a reset", () => {
		toggleLanguage("en");
		elsewhere({ languagesChosen: false });
		announce(SETTINGS_KEY);
		expect(currentSettings()).toEqual(START);
	});

	test("changes nothing here when only its view differs", () => {
		toggleSaved("a");
		const own = saved.value;
		elsewhere({ view: "plan" });
		announce(SETTINGS_KEY);
		expect(saved.value).toBe(own);
		expect(view.value).toBe("list");
	});

	test("is not heard when it stored something else", () => {
		elsewhere(ticked(true, true, true));
		announce("another-key");
		expect(languagesChosen.value).toBe(false);
	});

	test("is caught up with when a suspended tab is shown again", () => {
		elsewhere(ticked(true, true, true));
		page.visibilityState = "hidden";
		page.dispatchEvent(new Event("visibilitychange"));
		expect(languagesChosen.value).toBe(false);
		page.visibilityState = "visible";
		page.dispatchEvent(new Event("visibilitychange"));
		expect(languagesChosen.value).toBe(true);
	});
});

test("a choice that could not be stored stays when nothing else was stored", () => {
	blocked = true;
	toggleLanguage("de");
	setView("table");
	blocked = false;
	announce(SETTINGS_KEY);
	expect(languagesChosen.value).toBe(true);
	expect(view.value).toBe("table");
});
