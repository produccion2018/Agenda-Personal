import { addDays, dayOfWeek, diffDays, startOfWeek } from "./dates";

/** Cálculos de cumplimiento, rachas y estadísticas de hábitos (compartidos cliente/servidor). */

export type HabitLike = {
  frequency: string;
  days_of_week: number[];
  weekly_goal: number;
  times: string[];
  created_at: string;
};

export type Completion = { day: string; slot: string; status: "done" | "skipped" };

export function isScheduled(h: HabitLike, day: string) {
  if (h.frequency === "custom") return h.days_of_week.includes(dayOfWeek(day));
  return true;
}

export function slotsOf(h: HabitLike) {
  return h.times.length ? h.times : [""];
}

export function habitStats(h: HabitLike, completions: Completion[], today: string) {
  const slots = slotsOf(h);
  const byDay = new Map<string, Completion[]>();
  for (const c of completions) {
    const list = byDay.get(c.day) ?? [];
    list.push(c);
    byDay.set(c.day, list);
  }
  const doneCount = (day: string) =>
    (byDay.get(day) ?? []).filter((c) => c.status === "done").length;
  const dayDone = (day: string) => doneCount(day) >= slots.length;
  const created = h.created_at.slice(0, 10);

  let streak = 0;
  if (h.frequency === "weekly") {
    const goal = Math.max(1, h.weekly_goal);
    const weekDays = (start: string) =>
      Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((d) => doneCount(d) > 0).length;
    let week = startOfWeek(today, 1);
    if (weekDays(week) < goal) week = addDays(week, -7);
    while (week >= startOfWeek(created, 1) && weekDays(week) >= goal) {
      streak++;
      week = addDays(week, -7);
    }
  } else {
    let day = today;
    if (isScheduled(h, day) && !dayDone(day)) day = addDays(day, -1);
    for (let i = 0; i < 400 && day >= created; i++) {
      if (isScheduled(h, day)) {
        if (!dayDone(day)) break;
        streak++;
      }
      day = addDays(day, -1);
    }
  }

  // Cumplimiento de los últimos 30 días
  let expected = 0;
  let done = 0;
  const from = diffDays(today, created) < 29 ? created : addDays(today, -29);
  for (let d = from; d <= today; d = addDays(d, 1)) {
    if (!isScheduled(h, d)) continue;
    expected += h.frequency === "weekly" ? 0 : slots.length;
    done += Math.min(doneCount(d), slots.length);
  }
  if (h.frequency === "weekly") {
    const weeks = Math.max(1, Math.ceil((diffDays(today, from) + 1) / 7));
    expected = weeks * Math.max(1, h.weekly_goal);
    done = Math.min(
      expected,
      new Set(completions.filter((c) => c.status === "done" && c.day >= from).map((c) => c.day))
        .size,
    );
  }
  const rate30 = expected ? Math.round((done / expected) * 100) : 0;

  const weekStart = startOfWeek(today, 1);
  const thisWeek = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).filter(
    (d) => d <= today && doneCount(d) > 0,
  ).length;

  const todayList = byDay.get(today) ?? [];
  const todaySlots = slots.map((slot) => ({
    slot,
    status: (todayList.find((c) => c.slot === slot)?.status ?? null) as "done" | "skipped" | null,
  }));

  return { streak, rate30, thisWeek, todaySlots, scheduledToday: isScheduled(h, today) };
}
