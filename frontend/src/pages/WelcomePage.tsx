import { ArrowUpRight } from "@phosphor-icons/react";
import { useState } from "react";

import gymPhoto from "../assets/hardcore-gym.jpg";

import type { PublicSummary } from "../api";
import { Heatmap } from "../components/Heatmap";
import { Logo } from "../components/Logo";
import { PasscodeSheet } from "../components/PasscodeSheet";
import { GameDots, SetGlyph, TypeLegend, groupColor } from "../components/Progression";
import { TierIcon } from "../components/Tiers";
import { TutorialStrip, type Tutorial } from "../components/TutorialStrip";
import { YearWrapCard } from "../components/YearWrap";
import { useDesktop, usePublicSummary, useSession, useStartGuest } from "../hooks";
import { streaks } from "../lib/progress";
import { schemeText } from "../lib/sets";
import { STREAK_TIERS, WORKOUT_TIERS, tierAt, type Tier } from "../lib/tiers";
import { SITE_URL } from "../lib/site";
import { localIso, yearsSince } from "../lib/time";

/** When Sergio started training. */
const TRAINING_SINCE = "2014-08";

const TUTORIALS: Tutorial[] = [
  {
    id: "log",
    title: "Log a workout in a few taps",
    text: "Start the stopwatch, add an exercise, and every set is filled in from last time.",
  },
  {
    id: "progress",
    title: "See the progress add up",
    text: "Weeks in a row, and each lift's targets: more sets, more reps, then more weight.",
  },
  {
    id: "history",
    title: "Every workout, by month",
    text: "Filter by day type and open any workout, back to the first one.",
  },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// The lifts shown under "In training now", in this order: Sergio's four focus lifts (2026-11-23).
const SHOWN = ["dips", "chin-ups", "deadlift", "squat"];

/** The first screen without a session: the training log itself up front (live stats, the year of
 * training days, current targets), then who made it and how it works. Continue and I'm Sergio stay
 * in a bar at the bottom on phones; on computers, two columns. */
export function WelcomePage() {
  const session = useSession();
  const start = useStartGuest();
  const summary = usePublicSummary();
  const desktop = useDesktop();
  const [loggingIn, setLoggingIn] = useState(false);
  const today = localIso().slice(0, 10);
  const data = summary.data && summary.data.days.length > 0 ? summary.data : null;

  const header = (
    <header className="relative -mx-6 overflow-hidden px-6 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-3 lg:mx-0 lg:px-6 lg:pt-6">
      <img src={gymPhoto} alt="" width={1600} height={1067} className="absolute inset-0 h-full w-full object-cover object-[42%_50%] contrast-110 brightness-125 grayscale" />
      <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-stone-50 via-transparent to-stone-50/40" />
      {/* A deeper pool along the bottom: the mark always has dark ground under it. */}
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-stone-50 via-stone-50/45 to-transparent" />
      {/* Back to Sergio's site, where visitors come from (Sergio, 2026-11-24): a new tab. */}
      <a href={SITE_URL} target="_blank" rel="noopener noreferrer"
        className="absolute top-[calc(env(safe-area-inset-top)+0.75rem)] right-4 z-10 flex items-center gap-1 rounded-lg bg-stone-50/80 px-2.5 py-1.5 text-xs font-semibold text-stone-800 backdrop-blur lg:top-3">
        sergiovanegas.com <ArrowUpRight size={12} weight="bold" aria-hidden />
      </a>
      <div className="rise-in relative flex h-36 items-end justify-start gap-3 lg:h-44">
        <Logo size={36} className="mark-lift h-9 w-9 lg:h-12 lg:w-12" />
        <h1 className="mark-lift font-display text-4xl uppercase leading-none tracking-[0.14em] text-stone-950 lg:text-5xl">Gym</h1>
      </div>
    </header>
  );
  const note = (
    <div className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-3">
      <img src="/sergio.jpg" alt="Sergio" width={48} height={48} className="h-12 w-12 shrink-0 rounded-full object-cover ring-1 ring-stone-400 grayscale contrast-125" />
      <p className="text-sm text-stone-700">
        {/* Counted from August 2014, rounded up, so it never goes stale (Sergio, 2026-11-23). */}
        <b>Hi, I'm Sergio!</b> For {yearsSince(TRAINING_SINCE)} years, calisthenics and weightlifting have been one of the big rocks in my life.
        I use this app to log every workout and see my progress. Take a look!
      </p>
    </div>
  );
  const actions = (
    <Actions start={start} loginEnabled={!!session.data?.ownerLoginEnabled} onLogin={() => setLoggingIn(true)} />
  );
  const clips = (
    <section>
      <h2 className="mb-3 font-display text-2xl font-bold">How it works</h2>
      <TutorialStrip tutorials={TUTORIALS} />
    </section>
  );

  return (
    <div className="min-h-dvh pb-44 lg:pb-12">
      {desktop ? (
        <div className="mx-auto grid max-w-6xl grid-cols-[24rem_1fr] gap-14 px-12 pt-14">
          <div className="space-y-6">
            {header}
            {data && <Stats data={data} today={today} />}
            {data && <YearWrapCard source="public" who="Sergio" />}
            {note}
            <div className="space-y-3">{actions}</div>
          </div>
          <div className="min-w-0 space-y-8">
            {data && <TrainingDays data={data} today={today} />}
            {data && <InTraining data={data} />}
            {clips}
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-lg space-y-6 px-6">
          {header}
          {data && <Stats data={data} today={today} />}
          {data && <YearWrapCard source="public" who="Sergio" />}
          {data && <TrainingDays data={data} today={today} />}
          {data && <InTraining data={data} />}
          {note}
          {clips}
        </div>
      )}
      {!desktop && (
        // Always in reach on a phone, however far down the page is.
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-stone-50/95 px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
          <div className="mx-auto max-w-lg space-y-2">{actions}</div>
        </div>
      )}
      {loggingIn && <PasscodeSheet onClose={() => setLoggingIn(false)} />}
    </div>
  );
}

function Stats({ data, today }: { data: PublicSummary; today: string }) {
  const streak = streaks(data.days, today);
  const first = data.days[0].date;
  // The workouts and streak tiers next to their numbers (Sergio, 2026-11-23).
  const stats: [string, string, Tier | null][] = [
    [String(data.days.length), "workouts", tierAt(WORKOUT_TIERS, data.days.length)],
    [String(streak.current), "week streak", tierAt(STREAK_TIERS, streak.current)],
    [`${MONTHS[Number(first.slice(5, 7)) - 1]} '${first.slice(2, 4)}`, "since", null],
  ];
  return (
    <dl className="grid grid-cols-3 gap-2">
      {stats.map(([value, label, tier]) => (
        // Label first for screen readers, number on top on screen.
        <div key={label} className="flex flex-col-reverse justify-end rounded-2xl border border-stone-200 bg-white px-2.5 py-3">
          <dt className="mt-1 text-xs text-stone-500">
            {label}
            {tier && <span className="block font-semibold text-stone-700">{tier.name} tier</span>}
          </dt>
          <dd className="flex items-center gap-1.5 font-display text-[1.7rem] leading-none font-bold whitespace-nowrap lg:text-4xl">
            {value}
            {tier && <TierIcon tier={tier} size={22} className="shrink-0 lg:size-7" />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function TrainingDays({ data, today }: { data: PublicSummary; today: string }) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl font-bold">Training days</h2>
        <TypeLegend />
      </div>
      <Heatmap days={data.days} today={today} goalMarks={false} />
    </section>
  );
}

function InTraining({ data }: { data: PublicSummary }) {
  const lifts = SHOWN.map((id) => data.lifts.find((l) => l.exerciseId === id)).filter((l) => l !== undefined);
  if (lifts.length === 0) return null;
  const max = Math.max(...lifts.flatMap((l) => l.scheme.sets));
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <h2 className="font-display text-2xl font-bold">In training now</h2>
      <p className="text-sm text-stone-500">The current target for each lift: columns are sets, squares are reps.</p>
      <ul className="mt-3 space-y-3">
        {lifts.map((lift) => (
          <li key={lift.exerciseId} className="flex items-center gap-3">
            <div className="flex w-12 shrink-0 justify-center"><SetGlyph sets={lift.scheme.sets} max={max} color={groupColor(lift.group)} /></div>
            <div className="min-w-0 flex-1">
              <div className="text-sm text-stone-500">{lift.name}</div>
              <div className="font-display text-xl font-semibold">{schemeText(lift.scheme, lift.load)}</div>
            </div>
            <GameDots times={lift.times} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Actions({ start, loginEnabled, onLogin }: {
  start: ReturnType<typeof useStartGuest>; loginEnabled: boolean; onLogin: () => void;
}) {
  return (
    <>
      <p className="text-center text-sm text-stone-500 lg:text-left">
        Look around a copy of my real log. Your changes stay private and reset after 24 hours.
      </p>
      {start.error && <p className="text-center text-sm text-red-600">{start.error.message}</p>}
      <div className="flex gap-2 lg:flex-col">
        <button type="button" onClick={() => start.mutate()} disabled={start.isPending}
          className="flex-1 rounded-xl bg-blue-600 py-3.5 text-lg font-semibold text-white active:bg-blue-700 disabled:opacity-60">
          {start.isPending ? "Setting up…" : "Continue"}
        </button>
        {loginEnabled && (
          <button type="button" onClick={onLogin}
            className="rounded-xl border border-stone-300 px-5 py-3.5 text-lg font-semibold text-stone-700 lg:w-full">
            I'm Sergio
          </button>
        )}
      </div>
    </>
  );
}
