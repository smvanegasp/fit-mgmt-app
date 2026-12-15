import { CaretRight, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import type { Recaps, YearWrap as Wrap } from "../api";
import { useRecaps } from "../hooks";
import { addDays } from "../lib/progress";
import { schemeText } from "../lib/sets";
import { localIso } from "../lib/time";
import {
  cars, circleOrder, favouriteWeekday, grouped, hours, loadSeen, monthName, periodDays, periodStreak, periodWeeks,
  saveSeen, seenMark, signed, typeCounts,
} from "../lib/wrap";
import { lockScroll } from "../lib/scrollLock";
import { typeColor } from "./Progression";
import { TierIcon } from "./Tiers";

/** How long a story stays before the next one (tap to go on sooner, hold to pause). */
const STORY_MS = 6000;

type Who = "you" | "Sergio";

/**
 * The recaps as story circles (Sergio, 2026-12-14: like a social app's stories): one per year and
 * one per finished quarter of this year, all worked out from the log, so new ones appear by
 * themselves. A red ring hasn't been watched yet (kept on the phone), a gray one has; the ones not
 * watched come first. A circle plays its stories, then the next circle's, like stories everywhere.
 * On Train ("you") and on the welcome page (Sergio's).
 */
export function RecapCircles({ source, who }: { source: "public" | "session"; who: Who }) {
  const recaps = useRecaps(source);
  const [seen, setSeen] = useState(() => loadSeen());
  // The order is set when the page opens, so a circle doesn't jump away right after it's watched.
  const [openedSeen] = useState(seen);
  const [playing, setPlaying] = useState<{ order: Wrap[]; at: number } | null>(null);
  const list = recaps.data?.recaps.filter((r) => r.workouts > 0) ?? [];
  if (!recaps.data || list.length === 0) return null;
  const order = circleOrder(list, openedSeen);

  const watched = (recap: Wrap) => {
    setSeen((before) => {
      if (before.has(seenMark(recap))) return before;
      // A running period's old marks give way to the new one.
      const after = new Set([...before].filter((m) => !m.startsWith(`${recap.id}@`)));
      after.add(seenMark(recap));
      saveSeen(after);
      return after;
    });
  };

  return (
    <>
      <div className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0" role="list" aria-label="Recaps">
        {order.map((recap, i) => {
          const fresh = !seen.has(seenMark(recap));
          return (
            <button key={recap.id} type="button" role="listitem" onClick={() => setPlaying({ order, at: i })}
              aria-label={`${recap.label} recap${recap.final ? "" : ", so far"}${fresh ? ", not watched yet" : ""}`}
              className="flex w-[4.5rem] shrink-0 flex-col items-center gap-1.5">
              <span className={`flex size-[4.25rem] items-center justify-center rounded-full p-[3px] ${fresh ? "bg-blue-600" : "bg-stone-300"}`}>
                <span className="flex size-full flex-col items-center justify-center rounded-full border-[3px] border-stone-50 bg-white">
                  <span className={`font-display leading-none ${recap.kind === "year" ? "text-xl" : "text-2xl"}`}>
                    {recap.kind === "year" ? recap.year : recap.label.split(" ")[0]}
                  </span>
                </span>
              </span>
              <span className={`text-xs ${fresh ? "font-semibold text-stone-800" : "text-stone-500"}`}>
                {recap.kind === "quarter" ? recap.year : recap.final ? "Year" : "So far"}
              </span>
            </button>
          );
        })}
      </div>
      {playing && (
        <Stories data={recaps.data} order={playing.order} start={playing.at} who={who} onWatched={watched} onClose={() => setPlaying(null)} />
      )}
    </>
  );
}

function Stories({ data, order, start, who, onWatched, onClose }: {
  data: Recaps; order: Wrap[]; start: number; who: Who; onWatched: (recap: Wrap) => void; onClose: () => void;
}) {
  const today = localIso().slice(0, 10);
  const [at, setAt] = useState(start);
  const recap = order[at];
  const stories = useMemo(() => buildStories(recap, data.days, who, today), [recap, data.days, who, today]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const held = useRef<number | null>(null);
  const wasHold = useRef(false);

  useEffect(() => onWatched(recap), [recap, onWatched]);
  useEffect(() => lockScroll(), []);

  const lastRecap = at === order.length - 1;
  const last = index === stories.length - 1;
  // Past a recap's last story, the next circle plays (and after the last one, the stories close).
  const next = useCallback(() => {
    if (index + 1 < stories.length) setIndex(index + 1);
    else if (!lastRecap) { setAt(at + 1); setIndex(0); }
    else onClose();
  }, [index, stories.length, lastRecap, at, onClose]);
  const back = useCallback(() => {
    if (index > 0) setIndex(index - 1);
    else if (at > 0) { setAt(at - 1); setIndex(0); }
  }, [index, at]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === " ") next();
      else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, back, onClose]);

  // Pressing and holding pauses (like stories everywhere); a short tap moves: left third back, the rest on.
  const down = () => {
    wasHold.current = false;
    held.current = window.setTimeout(() => { wasHold.current = true; setPaused(true); }, 250);
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    if (held.current) window.clearTimeout(held.current);
    setPaused(false);
    if (wasHold.current) return;
    const box = e.currentTarget.getBoundingClientRect();
    if (e.clientX - box.left < box.width / 3) back();
    else next();
  };
  // The very last story waits for a tap (its button closes); every other one moves on by itself.
  const end = lastRecap && last;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${recap.label} recap`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 lg:p-8 motion-safe:animate-[fade-in_150ms_ease-out]">
      <div className="relative flex h-full w-full flex-col overflow-hidden bg-white text-stone-900 lg:aspect-[9/16] lg:h-full lg:max-h-[52rem] lg:w-auto lg:border lg:border-stone-300">
        {/* One bar per story: done ones full, the current one filling up. */}
        <div className="absolute inset-x-0 top-0 z-10 px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
          <div className="flex gap-1">
            {stories.map((s, i) => (
              <span key={`${recap.id}-${s.key}`} className="h-[3px] flex-1 overflow-hidden bg-stone-300">
                {i < index || (i === index && (reduced || end)) ? (
                  <span className="block h-full w-full bg-stone-900" />
                ) : i === index ? (
                  <span key={`${recap.id}-${index}`} onAnimationEnd={next}
                    className="block h-full w-full origin-left bg-stone-900 animate-[story-fill_linear_forwards]"
                    style={{ animationDuration: `${STORY_MS}ms`, animationPlayState: paused ? "paused" : "running" }} />
                ) : null}
              </span>
            ))}
          </div>
          <p className="mt-3 text-sm font-semibold">
            {recap.label}{recap.final ? "" : " · so far"}
            {order.length > 1 && <span className="font-normal text-stone-500"> · {at + 1} of {order.length}</span>}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close"
          className="absolute right-2 z-20 rounded p-2 text-stone-700 top-[calc(env(safe-area-inset-top)+1.5rem)]">
          <X size={24} weight="bold" aria-hidden />
        </button>
        <div className="flex min-h-0 flex-1 select-none flex-col touch-manipulation" onPointerDown={down} onPointerUp={up}
          onPointerCancel={() => setPaused(false)} onContextMenu={(e) => e.preventDefault()}>
          <div key={`${recap.id}-${stories[index].key}`} aria-live="polite"
            className="flex min-h-0 flex-1 flex-col justify-center px-7 pt-[calc(env(safe-area-inset-top)+5rem)] pb-[max(2rem,env(safe-area-inset-bottom))] motion-safe:animate-[story-in_350ms_ease-out]">
            {stories[index].body}
          </div>
        </div>
        {end && (
          <div className="flex gap-3 px-7 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <button type="button" onClick={() => setIndex(0)}
              className="flex-1 rounded-xl border border-stone-300 py-3 font-semibold text-stone-800">Watch again</button>
            <button type="button" onClick={onClose}
              className="flex-1 rounded-xl bg-blue-600 py-3 font-semibold text-white">Done</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ the stories

function Kicker({ children }: { children: ReactNode }) {
  return <p className="text-sm font-semibold tracking-widest text-blue-600 uppercase">{children}</p>;
}

function Big({ value, unit }: { value: string; unit?: string }) {
  return (
    <p className="mt-2 font-display leading-[0.9]">
      {/* Sergio's real totals run to 7 digits: smaller as the number grows, so it fits a phone. */}
      <span className={value.length > 7 ? "text-[4.25rem]" : value.length > 5 ? "text-[5.25rem]" : "text-[6.5rem]"}>{value}</span>
      {unit && <span className="ml-2 text-3xl text-stone-500">{unit}</span>}
    </p>
  );
}

function Line({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-lg text-stone-600">{children}</p>;
}

interface Story {
  key: string;
  body: ReactNode;
}

/** "April to June" for a quarter: its first and last month. */
function months(wrap: Wrap): string {
  return `${monthName(wrap.start.slice(0, 7))} to ${monthName(wrap.end.slice(0, 7))}`;
}

/** "+12 workouts vs Q2" style lines: the period before it, when it had any training. */
function versus(diff: number, unit: string, label: string): string {
  return diff === 0 ? `The same ${unit} as ${label}.` : `${signed(diff)} ${unit} vs ${label}.`;
}

function buildStories(wrap: Wrap, allDays: Recaps["days"], who: Who, today: string): Story[] {
  const you = who === "you";
  const quarter = wrap.kind === "quarter";
  const days = periodDays(allDays, wrap);
  const types = typeCounts(days);
  const streak = periodStreak(allDays, wrap, today);
  const weekday = favouriteWeekday(days);
  const soFar = !wrap.final;
  const before = wrap.compare;
  const stories: Story[] = [];

  stories.push({
    key: "intro",
    body: (
      <>
        <Kicker>{quarter ? `${wrap.year} · ${months(wrap)}` : soFar ? "The year so far" : "The year in review"}</Kicker>
        <p className="mt-3 font-display text-[8rem] leading-[0.85] text-blue-600">{quarter ? wrap.label.split(" ")[0] : wrap.year}</p>
        <p className="mt-4 font-display text-4xl leading-tight">
          {quarter ? `${you ? "Your" : "Sergio's"} quarter in iron` : `${you ? "Your year" : "Sergio's year"} in iron`}
        </p>
        <p className="mt-6 flex items-center gap-1 text-sm text-stone-500">Tap to go on <CaretRight size={14} aria-hidden /></p>
      </>
    ),
  });

  stories.push({
    key: "days",
    body: (
      <>
        <Kicker>Showed up</Kicker>
        <Big value={String(days.length)} unit="days" />
        <Line>{wrap.workouts} workouts{weekday ? `, most of them on a ${weekday}` : ""}.</Line>
        {before && <p className="mt-1 text-lg font-semibold text-stone-800">{versus(wrap.workouts - before.workouts, "workouts", before.label)}</p>}
        <PeriodGrid days={days} period={wrap} today={today} />
      </>
    ),
  });

  if (types.length > 0) {
    const max = Math.max(...types.map((t) => t.days));
    stories.push({
      key: "types",
      body: (
        <>
          <Kicker>The split</Kicker>
          <p className="mt-2 font-display text-5xl leading-none">{types[0].type} days led</p>
          <ul className="mt-8 space-y-4">
            {types.map((t) => (
              <li key={t.type}>
                <div className="flex items-baseline justify-between text-stone-800">
                  <span className="font-semibold">{t.type}</span>
                  <span className="font-display text-2xl">{t.days}</span>
                </div>
                <div className="mt-1 h-3 bg-stone-100">
                  <div className="h-full rounded-r-[3px]" style={{ width: `${(t.days / max) * 100}%`, background: typeColor(t.type) }} />
                </div>
              </li>
            ))}
          </ul>
        </>
      ),
    });
  }

  if (wrap.sets > 0) {
    const carCount = cars(wrap.lbsMoved);
    stories.push({
      key: "volume",
      body: (
        <>
          <Kicker>Moved</Kicker>
          <Big value={grouped(wrap.lbsMoved)} unit="lbs" />
          {carCount >= 2 && <Line>About {grouped(carCount)} cars' worth, one rep at a time.</Line>}
          {before && before.lbsMoved > 0 && (
            <p className="mt-1 text-lg font-semibold text-stone-800">{versus(wrap.lbsMoved - before.lbsMoved, "lbs", before.label)}</p>
          )}
          <div className="mt-10 grid grid-cols-2 gap-4 border-t border-stone-200 pt-5">
            <div><p className="font-display text-5xl">{grouped(wrap.sets)}</p><p className="text-stone-500">sets</p></div>
            <div><p className="font-display text-5xl">{grouped(wrap.reps)}</p><p className="text-stone-500">reps</p></div>
          </div>
        </>
      ),
    });
  }

  if (wrap.minutes > 0) {
    stories.push({
      key: "time",
      body: (
        <>
          <Kicker>Time under the bar</Kicker>
          <Big value={hours(wrap.minutes)} unit="hours" />
          <Line>About {Math.round(wrap.minutes / Math.max(1, wrap.workouts))} minutes a workout.</Line>
          {wrap.busiestMonth && (
            <Line>The busiest month: <span className="font-semibold text-stone-900">{monthName(wrap.busiestMonth)}</span>, {wrap.busiestMonthDays} days.</Line>
          )}
        </>
      ),
    });
  }

  if (wrap.topExercises.length > 0) {
    const [top, ...rest] = wrap.topExercises;
    stories.push({
      key: "favourites",
      body: (
        <>
          <Kicker>{you ? "Your" : "His"} number one</Kicker>
          <p className="mt-3 font-display text-6xl leading-[0.95]">{top.name}</p>
          <Line>{top.sessions} sessions.</Line>
          {rest.length > 0 && (
            <ol className="mt-8 space-y-2 border-t border-stone-200 pt-5 text-lg">
              {rest.map((x, i) => (
                <li key={x.exerciseId} className="flex items-baseline gap-3">
                  <span className="font-display text-2xl text-stone-400">{i + 2}</span>
                  <span className="flex-1">{x.name}</span>
                  <span className="text-stone-500">{x.sessions}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      ),
    });
  }

  const climbed = wrap.lifts.filter((l) => l.steps > 1);
  if (climbed.length > 0) {
    stories.push({
      key: "strength",
      body: (
        <>
          <Kicker>Stronger</Kicker>
          <p className="mt-2 font-display text-5xl leading-none">{climbed.reduce((n, l) => n + l.steps - 1, 0)} targets beaten</p>
          <ul className="mt-8 space-y-4">
            {climbed.map((l) => (
              <li key={l.exerciseId} className="border-t border-stone-200 pt-3">
                <p className="font-semibold">{l.name}</p>
                <p className="mt-0.5 text-stone-500">
                  {schemeText(l.start, l.load)} <span aria-label="to">→</span>{" "}
                  <span className="font-semibold text-stone-900">{schemeText(l.end, l.load)}</span>
                </p>
              </li>
            ))}
          </ul>
        </>
      ),
    });
  }

  if (streak.weeks > 0 || streak.longest > 0) {
    stories.push({
      key: "streak",
      body: (
        <>
          <Kicker>The streak</Kicker>
          <Big value={String(streak.weeks)} unit="weeks" />
          {streak.tier && (
            <p className="mt-4 flex items-center gap-2 text-xl font-semibold">
              <TierIcon tier={streak.tier} size={28} /> {streak.tier.name}
            </p>
          )}
          <Line>
            Longest run {streak.longest} weeks
            {streak.shieldsUsed > 0 ? ` · ${streak.shieldsUsed} ${streak.shieldsUsed === 1 ? "shield" : "shields"} used` : " · no shields needed"}.
          </Line>
        </>
      ),
    });
  }

  if (wrap.rides > 0 || wrap.cues > 0) {
    stories.push({
      key: "more",
      body: (
        <>
          <Kicker>Beyond the bar</Kicker>
          <div className="mt-4 space-y-8">
            {wrap.rides > 0 && (
              <div>
                <p className="font-display text-6xl">{wrap.rides} <span className="text-3xl text-stone-500">rides</span></p>
                <p className="text-lg text-stone-600">
                  {[wrap.rideOutputKj > 0 && `${grouped(wrap.rideOutputKj)} kJ`, wrap.rideMiles > 0 && `${wrap.rideMiles} miles`].filter(Boolean).join(" · ")}
                </p>
              </div>
            )}
            {wrap.cues > 0 && (
              <div>
                <p className="font-display text-6xl">{wrap.cues} <span className="text-3xl text-stone-500">cues</span></p>
                <p className="text-lg text-stone-600">learned and written down.</p>
              </div>
            )}
          </div>
        </>
      ),
    });
  }

  stories.push({
    key: "outro",
    body: (
      <>
        <Kicker>{wrap.label}</Kicker>
        <p className="mt-3 font-display text-6xl leading-[0.95]">
          {soFar ? "And it isn't over." : quarter ? `That was ${wrap.label.split(" ")[0]}.` : "That was the year."}
        </p>
        <dl className="mt-10 grid grid-cols-3 gap-3 border-t border-stone-200 pt-5">
          {[[String(days.length), "days"], [hours(wrap.minutes), "hours"], [grouped(wrap.sets), "sets"]].map(([v, k]) => (
            <div key={k}><dt className="sr-only">{k}</dt><dd className="font-display text-4xl">{v}</dd><p className="text-stone-500">{k}</p></div>
          ))}
        </dl>
      </>
    ),
  });
  return stories;
}

/** The period as a small grid: a column per week, Monday on top, each training day in its type's color. */
function PeriodGrid({ days, period, today }: { days: Recaps["days"]; period: Wrap; today: string }) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const weeks = periodWeeks(period, today);
  const inside = (date: string) => date >= period.start && date <= period.end;
  return (
    // A quarter's 14 weeks would make big squares: kept narrower.
    <div className={`mt-8 flex gap-[2px] ${period.kind === "quarter" ? "max-w-60" : ""}`} role="img"
      aria-label={`${days.length} training days in ${period.label}, by week`}>
      {weeks.map((monday) => (
        <div key={monday} className="flex flex-1 flex-col gap-[2px]">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => {
            const date = addDays(monday, i);
            const d = inside(date) ? byDate.get(date) : undefined;
            return <span key={i} className="block aspect-square w-full" style={{ background: d ? typeColor(d.type) : "var(--color-stone-200)" }} />;
          })}
        </div>
      ))}
    </div>
  );
}
