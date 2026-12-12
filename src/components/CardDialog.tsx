"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Analysis } from "../lib/types";
import { CARD_SIZE, cardData, drawCard, loadCardFonts } from "../lib/card";
import { saveBlob } from "../lib/download";

const FILE = "adsight-summary.png";

/** A PNG summary card drawn in this tab from the sensitive-free analysis. */
export function CardDialog({ safe, onClose }: { safe: Analysis; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [showTopics, setShowTopics] = useState(true);
  const [ready, setReady] = useState(false);
  const [msg, setMsg] = useState("");
  const data = useMemo(() => cardData(safe), [safe]);
  const canShareFiles = typeof navigator !== "undefined" && typeof navigator.canShare === "function";

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const handleClose = () => {
      if (!d.open) onCloseRef.current();
    };
    d.addEventListener("close", handleClose);
    if (!d.open) d.showModal();
    return () => {
      d.removeEventListener("close", handleClose);
      if (d.open) d.close();
    };
  }, []);

  useEffect(() => {
    let live = true;
    loadCardFonts().then(() => {
      const ctx = canvas.current?.getContext("2d");
      if (!live || !ctx) return;
      drawCard(ctx, data, { showTopics });
      setReady(true);
    });
    return () => { live = false; };
  }, [data, showTopics]);

  const blob = () => new Promise<Blob | null>((res) => canvas.current ? canvas.current.toBlob(res, "image/png") : res(null));

  const download = async () => {
    const b = await blob();
    if (b) saveBlob(FILE, b);
  };

  const share = async () => {
    setMsg("");
    const b = await blob();
    if (!b) return;
    const file = new File([b], FILE, { type: "image/png" });
    if (!navigator.canShare?.({ files: [file] })) {
      setMsg("This browser cannot share image files. Download the card instead.");
      return;
    }
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setMsg("Sharing did not work. Download the card instead.");
    }
  };

  return (
    <dialog ref={ref} aria-labelledby="card-h" className="card-dialog">
      <h2 id="card-h" style={{ marginBottom: 10 }}>Share a summary card</h2>
      <p>
        The image is drawn in this tab. It shows counts and broad areas only: no advertiser names, no searches or videos, no places, and no
        sensitive topics. Check it before you post it.
      </p>
      <canvas
        ref={canvas}
        width={CARD_SIZE.width}
        height={CARD_SIZE.height}
        className="card-canvas"
        role="img"
        aria-label={`Summary card: ${data.advertisersHolding} advertisers hold your data, ${data.statedTopics} topics named by platforms, ${data.inferredTopics} topics inferred from activity${showTopics && data.topCategories.length ? `. Strongest areas: ${data.topCategories.map((t) => t.name).join(", ")}` : ""}.`}
      />
      <label className="consent">
        <input type="checkbox" checked={showTopics} onChange={(e) => setShowTopics(e.target.checked)} />
        <span>Show my strongest areas (broad categories such as Food and Drink)</span>
      </label>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn cobalt" onClick={download} disabled={!ready}>Download image (PNG)</button>
        {canShareFiles && <button className="btn secondary" onClick={share} disabled={!ready}>Share</button>}
        <button className="btn secondary" onClick={() => ref.current?.close()}>Close</button>
      </div>
      {msg && <p role="status" style={{ marginTop: 10 }}>{msg}</p>}
    </dialog>
  );
}
