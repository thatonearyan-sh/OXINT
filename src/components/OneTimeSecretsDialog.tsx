"use client";

import { useEffect, useRef, useState } from "react";

export type OneTimeSecrets = {
  title: string;
  clientId?: string;
  entries: { label: string; value: string }[];
  csv?: string;
};

/** Secrets live only in component state. Closing the dialog discards them. */
export function OneTimeSecretsDialog({ data, onClose }: { data: OneTimeSecrets; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (element && !element.open) element.showModal();
    return () => { previous?.focus(); };
  }, []);

  async function copy(value: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
      setMessage("Copied to clipboard.");
    } catch {
      setMessage("Could not copy automatically. Select the text and copy it manually.");
    }
  }

  function downloadCsv() {
    if (!data.csv) return;
    const url = URL.createObjectURL(new Blob([data.csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = "oxint-api-keys-batch.csv";
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <dialog ref={dialog} className="one-time-secret-dialog" aria-labelledby="one-time-secret-title" aria-describedby="one-time-secret-help" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="one-time-secret-inner">
      <p className="one-time-secret-kicker">OXINT / SAVE YOUR CREDENTIALS</p>
      <h2 id="one-time-secret-title">{data.title}</h2>
      <p id="one-time-secret-help">Copy and save {data.entries.length === 1 ? "this secret" : "these secrets"} now. After you close this window, {data.entries.length === 1 ? "it cannot" : "they cannot"} be shown again.</p>
      {data.clientId && <p className="one-time-secret-client">Client ID: <strong>{data.clientId}</strong></p>}
      <div className="one-time-secret-list">
        {data.entries.map((entry, index) => <div className="one-time-secret-row" key={index}>
          <label htmlFor={`one-time-secret-${index}`}>{entry.label}</label>
          <textarea id={`one-time-secret-${index}`} readOnly rows={2} value={entry.value} onFocus={event => event.currentTarget.select()} spellCheck={false} />
          <button type="button" className="paper-btn" onClick={() => void copy(entry.value)}>Copy {data.entries.length === 1 ? "secret" : entry.label}</button>
        </div>)}
      </div>
      <p className="one-time-secret-feedback" role="status" aria-live="polite">{message}</p>
      <div className="one-time-secret-actions">
        {data.entries.length > 1 && <button type="button" className="paper-btn" onClick={() => void copy(data.entries.map(entry => `${entry.label}: ${entry.value}`).join("\n"))}>Copy all</button>}
        {data.csv && <button type="button" className="paper-btn" onClick={downloadCsv}>Download CSV</button>}
        <button type="button" className="pine-submit-btn" onClick={onClose}>Close</button>
      </div>
    </div>
  </dialog>;
}
