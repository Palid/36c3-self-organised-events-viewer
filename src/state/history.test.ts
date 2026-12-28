import { afterEach, beforeEach, expect, test } from "bun:test";
import { createModel, type Signal } from "@preact/signals";
import type { Payload, Session } from "../core/types";
import { reviveSchedule } from "../core/wire";
import sample from "../fixtures/sample-payload.json" with { type: "json" };
import { startHistory } from "./history";
import * as store from "./store";

const feed = reviveSchedule(sample as Payload);
const [first] = feed.sessions;
if (!first) throw new Error("The sample has no sessions");
const at = (time: string) => new Date(`2026-12-${time}:00+01:00`);
const make = (id: string, start: string, minutes: number, day: number) =>
	({ ...first, id, start: at(start), minutes, day }) satisfies Session;

const sessions = [
	make("ordinary", "27T14:00", 60, 1),
	make("night", "27T11:00", 30 * 60, 1),
	make("lounge", "27T13:00", 80 * 60, 1),
	make("today", "28T12:00", 60, 2),
];

type Page = NonNullable<Parameters<typeof startHistory>[0]>;
interface Entry {
	state: unknown;
	search: string;
}

const used: Signal<unknown>[] = [
	store.schedule,
	store.now,
	store.view,
	store.day,
	store.selectedId,
];
const before = used.map((state) => state.value);
const started: Disposable[] = [];

function visit(search: string, time: string, state: unknown = null) {
	const entries: Entry[] = [{ state, search }];
	let index = 0;
	let onPopState = () => {};
	const entry = () => entries[index] as Entry;
	const go = (step: number) => {
		if (!entries[index + step]) return;
		index += step;
		onPopState();
	};
	const history = {
		get state() {
			return entry().state;
		},
		pushState(state: unknown, _: string, search: string) {
			index += 1;
			entries.splice(index, Infinity, { state, search });
		},
		replaceState(state: unknown, _: string, search: string) {
			entries[index] = { state, search };
		},
		back: () => go(-1),
		forward: () => go(1),
	};
	const location = {
		get search() {
			return entry().search;
		},
	};
	leave();
	store.now.value = at(time);
	store.view.value = "list";
	store.day.value = 1;
	store.selectedId.value = null;
	// Owns the effects, so that they do not outlive the visit.
	const Visit = createModel(() => {
		startHistory({
			history,
			location,
			addEventListener: (_: string, listener: () => void) => {
				onPopState = listener;
			},
		} as unknown as Page);
		return {};
	});
	started.push(new Visit());
	return {
		back: history.back,
		forward: history.forward,
		entry,
		address: () => {
			const { view, ...rest } = Object.fromEntries(
				new URLSearchParams(entry().search),
			);
			expect(view).toBe("list");
			return rest;
		},
	};
}

function leave() {
	for (const visit of started.splice(0)) visit[Symbol.dispose]();
}

const shown = () => [store.day.value, store.selectedId.value];

beforeEach(() => {
	store.schedule.value = { ...feed, sessions };
});

afterEach(() => {
	leave();
	for (const [index, state] of used.entries()) state.value = before[index];
});

test("the current day stays out of the address of a session that still runs", () => {
	const page = visit("", "28T12:05");
	store.openSession("night");
	expect(shown()).toEqual([2, "night"]);
	expect(page.address()).toEqual({ s: "night" });
});

test("an address that names the current day loses it while the session runs", () => {
	const page = visit("?day=2&view=list&s=night", "28T12:05");
	expect(shown()).toEqual([2, "night"]);
	expect(page.address()).toEqual({ s: "night" });
});

test.each([
	["while the session runs", "28T16:59", 2, { s: "night" }],
	["on the day it ended", "28T17:00", 1, { day: "1", s: "night" }],
	["on the next day", "29T12:00", 1, { day: "1", s: "night" }],
])("that address opens %s", (_, time, day, address) => {
	const page = visit("?view=list&s=night", time);
	expect(shown()).toEqual([day, "night"]);
	expect(page.address()).toEqual(address);
});

test("Back, Forward and a reload stay on the current day while the session runs", () => {
	const page = visit("", "28T12:05");
	store.openSession("night");
	page.back();
	expect(shown()).toEqual([2, null]);
	expect(page.address()).toEqual({});
	page.forward();
	expect(shown()).toEqual([2, "night"]);
	expect(page.address()).toEqual({ s: "night" });
	const { state, search } = page.entry();
	visit(search, "28T12:06", state);
	expect(shown()).toEqual([2, "night"]);
});

test("the address stays as it is when the session ends while it is open", () => {
	const page = visit("", "28T12:05");
	store.openSession("night");
	store.now.value = at("28T17:00");
	expect(shown()).toEqual([2, "night"]);
	expect(page.address()).toEqual({ s: "night" });
	page.back();
	page.forward();
	expect(shown()).toEqual([1, "night"]);
	expect(page.address()).toEqual({ day: "1", s: "night" });
});

test("the address stays as it is when the next day begins while the session is open", () => {
	const page = visit("", "28T12:05");
	store.openSession("lounge");
	store.now.value = at("29T06:00");
	expect(shown()).toEqual([2, "lounge"]);
	expect(page.address()).toEqual({ s: "lounge" });
});

test("a day that the visitor chose stays in the address of a session still running", () => {
	const page = visit("", "28T12:05");
	store.openSession("night");
	store.selectDay(1);
	expect(page.address()).toEqual({ day: "1", s: "night" });
	store.selectDay(2);
	expect(page.address()).toEqual({ s: "night" });
	store.selectDay(3);
	expect(page.address()).toEqual({ day: "3", s: "night" });
	store.now.value = at("28T17:00");
	store.selectDay(2);
	expect(page.address()).toEqual({ day: "2", s: "night" });
});

test("the address of any other session names every day but the current one", () => {
	const page = visit("", "28T12:05");
	store.openSession("today");
	expect(page.address()).toEqual({ s: "today" });
	store.openSession("ordinary");
	expect(page.address()).toEqual({ day: "1", s: "ordinary" });
	store.selectDay(2);
	expect(page.address()).toEqual({ day: "2", s: "ordinary" });
});

test.each([
	["night", "28T18:00", 2],
	["night", "28T12:05", 3],
	["ordinary", "28T12:05", 2],
	["today", "28T12:05", 4],
])(
	"a link to %s with a day that does not list it keeps that day",
	(id, time, day) => {
		const page = visit(`?day=${day}&view=list&s=${id}`, time);
		expect(shown()).toEqual([day, id]);
		expect(page.address()).toEqual({ day: String(day), s: id });
	},
);
