import { useRef, useState } from "react";
import { useRevalidator } from "react-router";

interface Result {
  filename: string;
  ok: boolean;
  kind?: string;
  rows?: number;
  inserted?: number;
  updated?: number;
  warnings?: string[];
  error?: string;
}

// Vercel caps serverless request bodies at 4.5 MB, so each file goes up in its own request.
const MAX_BYTES = 4.4 * 1024 * 1024;

export function Uploader() {
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const revalidator = useRevalidator();

  async function upload(files: FileList | File[]) {
    setBusy(true);
    const out: Result[] = [];
    for (const file of Array.from(files)) {
      if (file.size > MAX_BYTES) {
        out.push({ filename: file.name, ok: false, error: `${(file.size / 1048576).toFixed(1)} MB is over the 4.4 MB per-file limit. Compress it with gzip, split the export by day or month, or load it with npm run import.` });
        setResults([...out]);
        continue;
      }
      const body = new FormData();
      body.append("file", file);
      try {
        const res = await fetch("/api/import", { method: "POST", body });
        const json = await res.json();
        out.push(res.ok ? { filename: file.name, ok: true, ...json } : { filename: file.name, ok: false, error: json.error ?? res.statusText });
      } catch (err) {
        out.push({ filename: file.name, ok: false, error: String(err) });
      }
      setResults([...out]);
    }
    setBusy(false);
    await revalidator.revalidate();
  }

  return (
    <div>
      <div
        className={`dropzone${drag ? " active" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) upload(e.dataTransfer.files); }}
      >
        <p style={{ marginBottom: 12 }}>Drag CSV or .csv.gz files here, or</p>
        <input ref={input} type="file" accept=".csv,.gz,text/csv,application/gzip" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Importing…" : "Choose files"}
        </button>
        <p className="small" style={{ marginTop: 12 }}>Up to 4.4 MB per file, or about 100 MB of CSV when gzipped. Re-uploading a file updates it instead of counting it twice.</p>
      </div>
      {results.length ? (
        <table className="plain-table" style={{ marginTop: 16 }}>
          <thead><tr><th>File</th><th>Detected as</th><th className="num">Rows</th><th className="num">New</th><th className="num">Updated</th><th style={{ paddingLeft: 16 }}>Notes</th></tr></thead>
          <tbody>
            {results.map((r, i) => (
              <tr key={i}>
                <td>{r.filename}</td>
                <td>{r.ok ? <span className="pill ok">{r.kind === "inventory" ? "Inventory" : r.kind?.toUpperCase()}</span> : <span className="pill bad">Failed</span>}</td>
                <td className="num">{r.rows ?? "—"}</td>
                <td className="num">{r.inserted ?? "—"}</td>
                <td className="num">{r.updated ?? "—"}</td>
                <td className="small muted" style={{ paddingLeft: 16 }}>{r.error ?? r.warnings?.join(" ") ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
