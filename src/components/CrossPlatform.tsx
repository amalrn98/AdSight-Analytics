import { useMemo } from "react";
import type { Analysis } from "../lib/types";
import { PLATFORM_LABEL } from "../lib/types";
import { crossPlatform, type Company } from "../lib/crossplatform";
import { plural } from "../lib/format";
import { Chip } from "./bits";

export function CrossPlatformView({ a, onSelect }: { a: Analysis; onSelect: (id: string) => void }) {
  const x = useMemo(() => crossPlatform(a), [a]);
  const cols = x.companies;

  if (cols.length < 2 && !x.advertisers.length) {
    return (
      <p className="lead">
        These files come from {cols.length ? `only ${cols[0]}` : "one company"}. Add exports from another company (Meta, Google, TikTok or LinkedIn) to see which topics and advertisers show up in more than one place.
      </p>
    );
  }

  const statedEverywhere = x.topics.filter((t) => t.companies.every((c) => t.by[c]?.knowledge === "stated")).length;

  return (
    <>
      <div className="stats">
        <div className="stat"><b>{x.topics.length}</b><span>topics in the data of {cols.length > 2 ? "two or more" : "both"} companies</span></div>
        <div className="stat"><b>{statedEverywhere}</b><span>of those stated by every company that has them</span></div>
        <div className="stat"><b>{x.advertisers.length}</b><span>advertisers on more than one platform</span></div>
        <div className="stat"><b>{cols.length}</b><span>companies in these files</span></div>
      </div>

      <div className="note">
        A topic in two exports means each company has its own evidence for it. It does not show that the companies shared data with each other, and an export can leave out what a company knows.
      </div>

      <h2 style={{ margin: "28px 0 12px" }}>Who has what</h2>
      {x.topics.length ? (
        <>
          <div className="legend" style={{ marginBottom: 12 }}>
            <span><i className="kcell stated" />The company's file states it</span>
            <span><i className="kcell inferred" />AdSight infers it from your activity there</span>
          </div>
          <div className="tablewrap">
            <table className="matrix">
              <thead><tr><th>Topic</th>{cols.map((c) => <th key={c} className="c">{c}</th>)}</tr></thead>
              <tbody>
                {x.topics.slice(0, 60).map((t) => (
                  <tr key={t.node.id}>
                    <td>
                      <button className="link-btn" onClick={() => onSelect(t.node.id)}>{t.node.name}</button>
                      {t.node.sensitive && <> <Chip kind="sens" /></>}
                      <br /><small>{t.node.path.slice(0, -1).join(" > ")}</small>
                    </td>
                    {cols.map((c) => <Cell key={c} company={c} v={t.by[c]} />)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {x.topics.length > 60 && <p>Showing the 60 strongest of {x.topics.length}.</p>}
        </>
      ) : (
        <p>No topic appears in the data of more than one company.</p>
      )}

      <h2 style={{ margin: "36px 0 12px" }}>Advertisers on more than one platform</h2>
      {x.advertisers.length ? (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Advertiser</th><th>Platforms</th><th>Seen / clicked</th><th>Why, from your export</th></tr></thead>
            <tbody>
              {x.advertisers.slice(0, 100).map(({ advertiser: r }) => (
                <tr key={r.name}>
                  <td><b>{r.name}</b></td>
                  <td>{r.platforms.map((p) => <span key={p} className="chip plat" style={{ marginRight: 4 }}>{PLATFORM_LABEL[p]}</span>)}</td>
                  <td>{r.impressions} / {r.clicks}</td>
                  <td style={{ maxWidth: 420 }}>{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No advertiser appears on more than one platform in these files.</p>
      )}
    </>
  );
}

function Cell({ company, v }: { company: Company; v?: { knowledge: "stated" | "inferred"; count: number } }) {
  if (!v) return <td className="c"><span className="sr">{company}: not found</span></td>;
  const label = `${company}: ${v.knowledge === "stated" ? "stated by the platform" : "inferred"}, ${plural(v.count, "signal")}`;
  return (
    <td className="c" title={label}>
      <i className={`kcell ${v.knowledge}`} aria-hidden="true" />
      <span className="sr">{label}</span>
      <small aria-hidden="true">{v.count}</small>
    </td>
  );
}
