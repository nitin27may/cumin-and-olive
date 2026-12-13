"use client";

import { useState } from "react";
import { Banner, Button } from "@/components/ui";
import { canSharePdf, copyText, fetchPdf, share } from "@/lib/plan/share";

type Note = { tone: "ok" | "bad"; text: string } | null;

/** The week as text: to the share sheet, or the clipboard where there is none. */
export function ShareWeekText({ text }: { text: string }) {
  const [note, setNote] = useState<Note>(null);

  async function copy() {
    setNote(await copyText(text) ? { tone: "ok", text: "Copied. Paste it into a message or a note." } : { tone: "bad", text: "Could not copy. Download the week pack instead." });
  }

  function send() {
    setNote(null);
    void share({ text }).then((outcome) => {
      if (outcome === "unsupported" || outcome === "failed") void copy();
    });
  }

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">The week as text</h3>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={send}>Share as text</Button>
        <Button variant="secondary" onClick={copy}>Copy as text</Button>
      </div>
      {note ? <Banner tone={note.tone}>{note.text}</Banner> : null}
    </div>
  );
}

/**
 * Sends the week pack as a file. The share sheet must open straight from a tap and the PDF takes a moment to build, so
 * the first tap makes the file and the second sends it. Where files cannot be shared it says to download it.
 */
export function SharePdf({ url }: { url: string }) {
  const [supported] = useState(canSharePdf);
  // Both belong to the address they were made from: changing what is in the pack starts again.
  const [made, setMade] = useState<{ url: string; file: File | null } | null>(null);
  const [problem, setProblem] = useState<{ url: string; text: string } | null>(null);
  if (!supported) return <p className="text-sm text-muted">To send the PDF, download it and attach it.</p>;
  const current = made?.url === url ? made : null;

  function prepare() {
    setProblem(null);
    setMade({ url, file: null });
    fetchPdf(url).then(
      (file) => setMade((m) => (m?.url === url ? { url, file } : m)),
      () => {
        setMade((m) => (m?.url === url ? null : m));
        setProblem({ url, text: "Could not make the PDF. Check your connection and try again." });
      },
    );
  }

  function send(file: File) {
    setProblem(null);
    void share({ files: [file] }).then((outcome) => {
      if (outcome === "failed" || outcome === "unsupported") setProblem({ url, text: "The share sheet did not open. Download the PDF and send it from your files." });
    });
  }

  return (
    <div className="space-y-2">
      {current?.file ? (
        <Button variant="secondary" className="w-full" onClick={() => send(current.file!)}>Send the PDF</Button>
      ) : (
        <Button variant="secondary" className="w-full" loading={!!current} onClick={prepare}>Share week pack (PDF)</Button>
      )}
      <p className="text-sm text-muted" aria-live="polite">{current ? (current.file ? "The PDF is ready. Tap Send the PDF." : "Making the PDF") : ""}</p>
      {problem?.url === url ? <Banner tone="bad">{problem.text}</Banner> : null}
    </div>
  );
}
