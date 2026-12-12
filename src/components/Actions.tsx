import { useEffect, useMemo, useRef, useState } from "react";
import type { AdvertiserResult, Analysis } from "../lib/types";
import { PLATFORM_LABEL } from "../lib/types";
import { buildActions, type Action } from "../lib/actions";
import { KIND_LABEL, LAW_LABEL, buildLetter, type Law, type RequestKind } from "../lib/letters";
import { saveText, slugify } from "../lib/download";

const PRIORITY: Record<Action["priority"], string> = { 1: "Do these first", 2: "Then review what platforms use", 3: "Housekeeping" };

export function ActionsView({ a }: { a: Analysis }) {
  const actions = useMemo(() => buildActions(a), [a]);
  // Ticks live only in this tab's memory, like everything else.
  const [done, setDone] = useState<Set<string>>(new Set());
  const letterTargets = useMemo(() => {
    const seen = new Map<string, AdvertiserResult>();
    for (const act of actions) for (const r of act.letterFor ?? []) seen.set(r.name, r);
    for (const r of a.advertisers) if (r.methods.length && !seen.has(r.name)) seen.set(r.name, r);
    return [...seen.values()];
  }, [actions, a.advertisers]);

  if (!actions.length) return <p className="lead">No actions came out of these files. Add an export that includes ads information.</p>;
  const toggle = (id: string) => setDone((s) => { const x = new Set(s); x.has(id) ? x.delete(id) : x.add(id); return x; });

  return (
    <>
      <p className="lead">Each step below comes from something in your files. Platforms rename their menus often, so treat the paths as directions. Ticks are not saved.</p>
      <p><b>{done.size} of {actions.length}</b> done.</p>
      {([1, 2, 3] as const).map((p) => {
        const group = actions.filter((x) => x.priority === p);
        if (!group.length) return null;
        return (
          <section key={p}>
            <h2 style={{ margin: "28px 0 12px" }}>{PRIORITY[p]}</h2>
            <ol className="actions">
              {group.map((x) => (
                <li key={x.id} className={done.has(x.id) ? "done" : ""}>
                  <label className="consent" style={{ margin: 0 }}>
                    <input type="checkbox" checked={done.has(x.id)} onChange={() => toggle(x.id)} />
                    <span><b>{x.title}</b> <span className="chip plat">{x.company}</span></span>
                  </label>
                  <div className="abody">
                    <p>{x.why}</p>
                    <p className="steps">{x.steps.join(" › ")}</p>
                    {x.link && <p><a href={x.link.href} target="_blank" rel="noopener noreferrer">{x.link.label}</a> (opens the platform, not AdSight)</p>}
                    {x.items && x.items.length > 0 && (
                      <details>
                        <summary>{x.items.length} named in your files</summary>
                        <p className="items">{x.items.join(", ")}</p>
                      </details>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
      {letterTargets.length > 0 && <LetterBuilder targets={letterTargets} />}
    </>
  );
}

function LetterBuilder({ targets }: { targets: AdvertiserResult[] }) {
  const [who, setWho] = useState(targets[0].name);
  const [law, setLaw] = useState<Law>("gdpr");
  const [kind, setKind] = useState<RequestKind>("both");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  const target = targets.find((t) => t.name === who) ?? targets[0];
  const letter = buildLetter({ law, kind, advertiser: target.name, platforms: target.platforms.map((p) => PLATFORM_LABEL[p]), methods: target.methods, name, email, date: new Date() });
  const text = `Subject: ${letter.subject}\n\n${letter.body}\n`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="letter">
      <h2 style={{ margin: "40px 0 8px" }}>Write a data request</h2>
      <p>For advertisers that hold your data, a written request is the only way to see what they have and have it deleted. AdSight fills in a template here; you check it and send it yourself. It is a template, not legal advice.</p>
      <div className="lform">
        <label>Advertiser
          <select value={target.name} onChange={(e) => setWho(e.target.value)}>
            {targets.map((t) => <option key={t.name} value={t.name}>{t.name}{t.methods.includes("data-file") ? " (customer list)" : ""}</option>)}
          </select>
        </label>
        <label>Law
          <select value={law} onChange={(e) => setLaw(e.target.value as Law)}>
            {(Object.keys(LAW_LABEL) as Law[]).map((l) => <option key={l} value={l}>{LAW_LABEL[l]}</option>)}
          </select>
        </label>
        <label>Request
          <select value={kind} onChange={(e) => setKind(e.target.value as RequestKind)}>
            {(Object.keys(KIND_LABEL) as RequestKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
        <label>Your name (optional)<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
        <label>Email the advertiser may have (optional)<input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></label>
      </div>
      <p style={{ color: "var(--ink-2)", fontSize: "0.9rem" }}>Your name and email stay in this tab. They are not saved.</p>
      <textarea className="lpreview" readOnly value={text} aria-label="Letter preview" rows={16} />
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn cobalt" onClick={copy}>{copied ? "Copied" : "Copy letter"}</button>
        <button className="btn secondary" onClick={() => saveText(`data-request-${slugify(target.name)}.txt`, "text/plain", text)}>Download as text</button>
      </div>
      <p style={{ marginTop: 10 }}>Send it to the privacy contact in {target.name}'s privacy policy. Keep a copy and the date you sent it.</p>
    </section>
  );
}
