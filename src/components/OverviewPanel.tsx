"use client";

import { useCallback, useEffect, useState } from "react";

type Stats = {
  questions: number;
  answered: number;
  smalltalk: number;
  held: number;
  open: number;
  conversations: number;
  avg_ms: number | null;
  days: { day: string; answered: number; held: number }[];
  topSources: { title: string; uses: number }[];
};

export function OverviewPanel({ slug, name, version, goInbox }: { slug: string; name: string; version: number; goInbox: () => void }) {
  const [s, setS] = useState<Stats | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/b/${slug}/stats`, { cache: "no-store" });
    setS(await res.json());
  }, [slug]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data on mount and after changes elsewhere
    load();
  }, [load, version]);

  const real = s ? s.answered + s.held : 0; // questions about the business (greetings excluded)
  const rate = s && real ? Math.round((s.answered / real) * 100) : null;
  const max = s ? Math.max(1, ...s.days.map((d) => d.answered + d.held)) : 1;

  return (
    <>
      <div className="eyebrow">Overview</div>
      <h1 className="dash__title">How {name}&apos;s assistant is doing</h1>
      <p className="dash__sub">Every answer below was checked against your documents before it was sent. Anything it couldn&apos;t prove went to your inbox instead.</p>

      <div className="stats stats--4">
        <div className="stat">
          <b>{s ? s.questions : "–"}</b>
          <span>messages answered</span>
        </div>
        <div className="stat">
          <b>{rate === null ? "–" : `${rate}%`}</b>
          <span>answered with proof</span>
        </div>
        <button className={`stat stat--link ${s?.open ? "stat--alert" : ""}`} onClick={goInbox}>
          <b>{s ? s.open : "–"}</b>
          <span>waiting in your inbox →</span>
        </button>
        <div className="stat">
          <b>{s?.avg_ms ? `${(s.avg_ms / 1000).toFixed(0)} s` : "–"}</b>
          <span>average reply time</span>
        </div>
      </div>

      <section className="card">
        <div className="card__head">
          <b>Last 7 days</b>
          <span className="legend">
            <span>
              <i className="swatch swatch--1" /> Answered with proof
            </span>
            <span>
              <i className="swatch swatch--2" /> Handed to your team
            </span>
          </span>
        </div>
        <div className="bars" role="img" aria-label="Questions per day for the last 7 days, answered and handed to the team">
          {s?.days.map((d, i) => {
            const total = d.answered + d.held;
            const label = new Date(d.day + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric" });
            return (
              <div key={d.day} className="bars__col" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}>
                {hover === i && (
                  <div className="tip" role="tooltip">
                    <b>{label}</b>
                    <span>
                      <i className="swatch swatch--1" /> {d.answered} answered
                    </span>
                    <span>
                      <i className="swatch swatch--2" /> {d.held} handed to team
                    </span>
                  </div>
                )}
                <div className="bars__stack" style={{ height: `${(total / max) * 100}%` }}>
                  {d.held > 0 && <div className="bars__seg bars__seg--2" style={{ flexGrow: d.held }} />}
                  {d.answered > 0 && <div className="bars__seg bars__seg--1" style={{ flexGrow: d.answered }} />}
                </div>
                <span className="bars__label">{label}</span>
              </div>
            );
          })}
        </div>
        <table className="sr-only">
          <caption>Questions per day</caption>
          <thead>
            <tr>
              <th>Day</th>
              <th>Answered with proof</th>
              <th>Handed to team</th>
            </tr>
          </thead>
          <tbody>
            {s?.days.map((d) => (
              <tr key={d.day}>
                <td>{d.day}</td>
                <td>{d.answered}</td>
                <td>{d.held}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <div className="card__head">
          <b>Documents customers rely on most</b>
        </div>
        {s && s.topSources.length === 0 && <p className="muted">No answers yet.</p>}
        <ol className="top">
          {s?.topSources.map((t) => (
            <li key={t.title}>
              <span>{t.title}</span>
              <b>{t.uses}</b>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
