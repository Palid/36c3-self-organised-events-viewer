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

type Schedules = {
  schedule: PresentableEvent;
  selfOrganizedSchedule: PresentableEvent;
};

const emptySchedules = (version: string): Schedules => ({
  schedule: { data: [], version },
  selfOrganizedSchedule: { data: [], version: "unavailable" },
});

// schedule.json has no session kind (the hub API that does needs a token), so infer it:
// the official programme is imported from the CCC's own pretalx, SoS sessions run in the "SoS …" rooms
const sessionKind = (event: FeedEvent) => {
  if (event.origin_url?.startsWith("https://cfp.cccv.de/")) return "official";
  if (/^sos\b/i.test(event.room)) return "sos";
  return "assembly";
};

const mapEvent = (event: FeedEvent, day: number): ExtendedEvent => {
  const kind = sessionKind(event);
  return {
    id: event.id,
    guid: event.guid,
    title: event.title,
    subtitle: event.subtitle ?? null,
    date: event.date,
    start: event.start,
    duration: event.duration,
    room: event.room,
    slug: event.slug,
    url: event.url,
    language: event.language ?? null,
    track: event.track ?? null,
    type: kind,
    abstract: "",
    description: event.description || event.abstract || "",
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
  const dates = conference.days.map((day) => day.date);
  const events: ExtendedEvent[] = [];
  let skipped = 0;

  conference.days.forEach((day, scheduleDay) => {
    for (const rawEvent of Object.values(day.rooms).flat()) {
      const event = scheduleFeedEventSchema.safeParse(rawEvent);
      if (!event.success) {
        skipped++;
        continue;
      }
      // A schedule day runs until 06:00 the next morning, the day filter goes by calendar date
      const calendarDay = dates.indexOf(event.data.date.slice(0, 10));
      events.push(
        mapEvent(event.data, calendarDay === -1 ? scheduleDay : calendarDay)
      );
    }
  });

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
