import { Container } from "@mui/material";
import EventsList from "../components/EventsList";
import {
  type ExtendedEvent,
  type PresentableEvent,
  ScheduleType,
} from "../types";

import { readFileSync } from "fs";
import { resolve } from "path";
import { type z } from "zod";
import { scheduleFeedEventSchema, scheduleFeedSchema } from "./_schema";
import { SCHEDULE_URI } from "./congress";

type FeedEvent = z.infer<typeof scheduleFeedEventSchema>;
type FeedDay = z.infer<
  typeof scheduleFeedSchema
>["schedule"]["conference"]["days"][number];

type Schedules = {
  schedule: PresentableEvent;
  selfOrganizedSchedule: PresentableEvent;
};

const emptySchedules = (version: string): Schedules => ({
  schedule: { data: [], version },
  selfOrganizedSchedule: { data: [], version: "unavailable" },
});

const formatDuration = (start: string, end: string) => {
  const minutes = Math.round((Date.parse(end) - Date.parse(start)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 0) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
};

// A schedule day runs until 06:00 the next morning, the day filter goes by calendar date
const dayIndex = (start: string, days: FeedDay[]) => {
  const calendarDay = days.findIndex((day) => day.date === start.slice(0, 10));
  if (calendarDay !== -1) return calendarDay;
  const time = Date.parse(start);
  return days.findIndex(
    (day) => Date.parse(day.start) <= time && time < Date.parse(day.end)
  );
};

const mapEvent = (event: FeedEvent, day: number): ExtendedEvent => {
  const kind = event.meta?.kind ?? "other";
  return {
    id: 0,
    guid: event.guid,
    title: event.title,
    subtitle: event.subtitle ?? null,
    date: event.start,
    start: event.start.slice(11, 16),
    duration: formatDuration(event.start, event.end),
    room: event.room?.name ?? event.location?.name ?? "[MISSING LOCATION]",
    slug: event.slug,
    url: event.url,
    language: event.languages?.join(", ") || null,
    track: event.track?.slug ?? null,
    type: kind,
    abstract: "",
    description:
      event.description?.en || event.description?.de || event.abstract || "",
    logo: null,
    persons: [],
    links: [],
    attachments: [],
    day,
    category:
      kind === "official"
        ? ScheduleType.MAIN_EVENT
        : ScheduleType.SELF_ORGANIZED_EVENT,
  };
};

const parseSchedule = (json: unknown): Schedules => {
  const feed = scheduleFeedSchema.safeParse(json);
  if (!feed.success) {
    console.warn("Schedule parse failed:", feed.error);
    return emptySchedules("parse error");
  }

  const { version, conference } = feed.data.schedule;
  const events: ExtendedEvent[] = [];
  let skipped = 0;

  for (const rawEvent of feed.data.schedule.events) {
    const event = scheduleFeedEventSchema.safeParse(rawEvent);
    if (!event.success) {
      skipped++;
      continue;
    }
    events.push(
      mapEvent(event.data, dayIndex(event.data.start, conference.days))
    );
  }

  if (skipped > 0) {
    console.warn(`Skipped ${skipped} malformed schedule events`);
  }

  return {
    schedule: {
      data: events.filter((e) => e.category === ScheduleType.MAIN_EVENT),
      version,
    },
    selfOrganizedSchedule: {
      data: events.filter(
        (e) => e.category === ScheduleType.SELF_ORGANIZED_EVENT
      ),
      version,
    },
  };
};

async function fetchSchedule(): Promise<Schedules> {
  const response = await fetch(SCHEDULE_URI, {
    next: { revalidate: 300, tags: ["events"] },
  });
  if (!response.ok) {
    console.warn(`Schedule fetch failed: ${response.status}`);
    return emptySchedules(`API error (${response.status})`);
  }
  return parseSchedule(await response.json());
}

async function fetchData(): Promise<Schedules> {
  if (process.env.USE_FAKE_EVENTS === "true") {
    const json = readFileSync(resolve(__dirname, "../", "db.json"), "utf-8");
    return parseSchedule(JSON.parse(json));
  }

  try {
    return await fetchSchedule();
  } catch (error) {
    console.error("Failed to fetch data:", error);
    return emptySchedules("fetch error");
  }
}

export default async function HomePage() {
  const { schedule, selfOrganizedSchedule } = await fetchData();
  return (
    <Container style={{ paddingTop: 8, maxWidth: "100%" }}>
      <EventsList
        schedule={schedule}
        selfOrganizedSchedule={selfOrganizedSchedule}
      />
    </Container>
  );
}
