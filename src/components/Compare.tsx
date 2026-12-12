import { useEffect, useMemo, useRef, useState } from "react";
import type { Analysis, CategoryNode } from "../lib/types";
import { PLATFORM_LABEL } from "../lib/types";
import { runAnalysis, type Job, type Progress } from "../lib/client";
import { diffAnalyses } from "../lib/diff";
import { fmtDate, pct, plural } from "../lib/format";
import { wanted } from "../lib/archive";

/** Pick and analyse a second export. The job runs in its own worker and stops if this panel goes away. */
export function CompareLoader({ onLoaded, onClose }: { onLoaded: (a: Analysis) => void; onClose: () => void }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const job = useRef<Job | null>(null);
  useEffect(() => () => job.current?.cancel(), []);

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter((f) => /\.zip$/i.test(f.name) || wanted((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name));
    e.target.value = "";
    if (!files.length) return;
    setError(null);
    setProgress({ stage: "Starting", done: 0, total: 1 });
    let j: Job;
    try {
      j = runAnalysis(files, setProgress);
    } catch (err) {
      setError((err as Error).message || "Could not start the analysis worker in this browser.");
      setProgress(null);
      return;
    }
    job.current = j;
    j.promise
      .then((r) => {
        if (!r.full.counts.signals && !r.full.advertisers.length && !r.full.devices.length) setError(r.full.warnings.join(" ") || "None of these files were recognised.");
        else onLoaded(r.full);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => {
        job.current = null;
        setProgress(null);
      });
  };

  return (
    <div className="note stated noprint" style={{ maxWidth: "none" }}>
      <h3 style={{ marginBottom: 6 }}>Compare with another export</h3>
      <p>Choose an older (or newer) export from the same accounts, for example one you downloaded before changing your ad settings. It is read in this tab like the first one, and AdSight works out which is earlier from the dates inside.</p>
      {progress ? (
        <div className="row">
          <span>{progress.stage}: {progress.done} of {progress.total}</span>
          <button className="btn secondary" onClick={() => { job.current?.cancel(); job.current = null; setProgress(null); }}>Cancel</button>
        </div>
      ) : (
        <div className="row">
          <label className="btn cobalt">Choose ZIP or files<input type="file" multiple accept=".zip,.json,.csv,.html,.txt" hidden onChange={pick} /></label>
          <button className="btn secondary" onClick={onClose}>Close</button>
        </div>
      )}
      {error && <div className="err" role="alert">{error}</div>}
    </div>
  );
}

export function ChangesView({ current, other, onClear }: { current: Analysis; other: Analysis; onClear: () => void }) {
  const d = useMemo(() => diffAnalyses(current, other), [current, other]);
  const span = (a: Analysis) => `${fmtDate(a.span.first, a.timezone)} to ${fmtDate(a.span.last, a.timezone)}`;
  const names = (ns: CategoryNode[]) => ns.map((n) => n.name);

  return (
    <>
      <p className="lead">
        <b>Earlier export:</b> data from {span(d.earlier)}{d.earlier === current ? " (the one you opened first)" : ""}.<br />
        <b>Later export:</b> data from {span(d.later)}{d.later === current ? " (the one you opened first)" : ""}.
      </p>
      <p><button className="link-btn" onClick={onClear}>Remove the comparison</button></p>
      {d.caveats.length > 0 && <div className="note"><b>The two exports do not contain the same files.</b><ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>{d.caveats.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      {d.same && <p>Nothing AdSight tracks changed between the two exports.</p>}

      <div className="cols">
        <Change title="Advertisers newly holding your data" items={d.advertisers.added.map((r) => `${r.name} (${r.platforms.map((p) => PLATFORM_LABEL[p]).join(", ")})`)} tone="up" />
        <Change title="Advertisers no longer listed" items={d.advertisers.removed.map((r) => r.name)} tone="down" note="If you hid these advertisers or asked them to delete your data, this is where it shows." />
        <Change title="Advertisers using a new method" items={d.advertisers.newMethods.map((m) => `${m.advertiser.name}: ${m.methods.join(", ").replace("data-file", "customer list")}`)} tone="up" />
        <Change title="Topics platforms newly state" items={names(d.stated.added)} tone="up" />
        <Change title="Topics platforms no longer state" items={names(d.stated.removed)} tone="down" />
        <Change title="Inferred topics getting stronger" items={d.inferred.rising.map((s) => `${s.node.name}: ${pct(s.from)} to ${pct(s.to)}`)} tone="up" />
        <Change title="Inferred topics fading" items={d.inferred.falling.map((s) => `${s.node.name}: ${pct(s.from)} to ${pct(s.to)}`)} tone="down" />
        <Change title="New inferred topics" items={names(d.inferred.added)} tone="up" />
        <Change title="Inferred topics gone" items={names(d.inferred.removed)} tone="down" />
        <Change title="New businesses reporting your activity" items={d.offPlatform.added} tone="up" />
        <Change title="Businesses no longer reporting" items={d.offPlatform.removed} tone="down" />
        <Change title="New devices" items={d.devices.added.map((x) => `${x.label} (${PLATFORM_LABEL[x.platform]})`)} tone="up" />
      </div>
      <p style={{ marginTop: 24, color: "var(--ink-2)" }}>Inferred topics count as stronger or fading when their score moves by 15 points or more. Scores depend on how recent the activity is, so an older export naturally shows older interests.</p>
    </>
  );
}

function Change({ title, items, tone, note }: { title: string; items: string[]; tone: "up" | "down"; note?: string }) {
  if (!items.length) return null;
  return (
    <section className={`change ${tone}`}>
      <h3>{title} <span className="chip plat">{plural(items.length, "item")}</span></h3>
      {note && <p style={{ color: "var(--ink-2)", fontSize: "0.9rem" }}>{note}</p>}
      <ul>{items.slice(0, 40).map((t) => <li key={t}>{t}</li>)}</ul>
      {items.length > 40 && <p>and {items.length - 40} more.</p>}
    </section>
  );
}
