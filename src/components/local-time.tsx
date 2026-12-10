"use client";
import { useEffect, useState } from "react";

const clock = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
const dayMonth = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit" });
const fullDate = new Intl.DateTimeFormat("de-DE", { dateStyle: "short" });
const tooltip = new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeStyle: "short" });

/** Kompakte Zeitangabe in der Zeitzone des Browsers: „Heute, 12:57“, „Gestern, 09:45“, „09.12., 08:18“. */
export function relativeLabel(date: Date, now: Date = new Date()): string {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return "Heute, " + clock.format(date);
  if (days === 1) return "Gestern, " + clock.format(date);
  if (date.getFullYear() === now.getFullYear()) return dayMonth.format(date) + ", " + clock.format(date);
  return fullDate.format(date);
}

export function LocalTime({ value }: { value: string }) {
  const [label, setLabel] = useState<{ text: string; title: string } | null>(null);
  useEffect(() => {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) setLabel({ text: relativeLabel(date), title: tooltip.format(date) });
  }, [value]);
  return <time dateTime={value} title={label?.title}>{label?.text ?? " "}</time>;
}
