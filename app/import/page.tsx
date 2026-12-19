import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { getRecentImports } from "@/lib/queries";
import { isDbConfigured } from "@/lib/mongodb";
import { longDate } from "@/lib/format";
import { Card, Notice, PageHead, Pill, Placeholder } from "@/components/ui";
import { SetupNeeded } from "@/components/DataGuard";
import { ClearDataButton, LoadSampleButton } from "@/components/ActionButtons";
import { Uploader } from "@/components/Uploader";
import { getCurrentUser } from "@/lib/auth";

export default function ImportPage() {
  return (
    <>
      <PageHead title="Import data" description="Upload billing exports from each cloud. Every format is converted into the same daily records, so costs line up across clouds." />
      <Suspense fallback={<Placeholder height={420} />}>
        <ImportContent />
      </Suspense>
    </>
  );
}

const GUIDES = [
  {
    name: "AWS",
    file: "Cost and Usage Report (CUR)",
    steps: [
      "Billing and Cost Management → Data Exports → Create export.",
      "Choose Standard data export (CUR 2.0) or Legacy CUR, daily granularity, CSV, and include resource IDs.",
      "Download the CSV from the S3 bucket it writes to.",
    ],
  },
  {
    name: "Google Cloud",
    file: "Billing export to BigQuery",
    steps: [
      "Billing → Billing export → turn on Detailed usage cost export to BigQuery.",
      "In BigQuery, query the export table for the days you want.",
      "Save results → CSV (local file).",
    ],
  },
  {
    name: "Azure",
    file: "Cost Management export",
    steps: [
      "Cost Management → Exports → Add, type Cost and usage details (actual cost).",
      "Pick a storage account and CSV format, then run it.",
      "Download the CSV from the storage container.",
    ],
  },
  {
    name: "Resource inventory",
    file: "Needed for recommendations",
    steps: [
      "One row per VM or disk: provider, resource_id, resource_type (vm or disk), size, vcpus, state, attached_to, avg_cpu_pct_14d, max_cpu_pct_14d.",
      "Export it from CloudWatch, Cloud Monitoring or Azure Monitor, or a script.",
    ],
  },
];

async function ImportContent() {
  await connection();
  if (!isDbConfigured()) return <SetupNeeded />;
  const [imports, me] = await Promise.all([getRecentImports(12), getCurrentUser()]);
  const isAdmin = me?.role === "admin";
  return (
    <div className="stack">
      {!isAdmin ? (
        <Notice
          tone="info"
          title="Only admins can import or delete data"
          action={me ? undefined : <Link className="btn btn-sm" href="/login?next=/import">Sign in</Link>}
        >
          You can still see what&apos;s been imported and how to get each export.
        </Notice>
      ) : null}
      {isAdmin ? (
        <div className="grid grid-main">
          <Card title="Upload files" subtitle="Drop any mix of AWS, Google Cloud, Azure and inventory CSVs. The type is detected automatically.">
            <Uploader />
          </Card>
          <Card title="Just trying it out?" subtitle="Load 90 days of made-up spend for a 5-team company on all three clouds.">
            <div className="actions">
              <LoadSampleButton />
            </div>
            <p className="hint">This replaces any data already loaded. The sample includes spikes, idle machines and forgotten disks to find.</p>
            <p className="small muted" style={{ marginTop: 14 }}>Or download the sample files and upload them yourself:</p>
            <div className="actions small" style={{ marginTop: 6, gap: 14 }}>
              <a href="/api/sample/aws" download>AWS</a>
              <a href="/api/sample/gcp" download>Google Cloud</a>
              <a href="/api/sample/azure" download>Azure</a>
              <a href="/api/sample/inventory" download>Inventory</a>
            </div>
          </Card>
        </div>
      ) : null}

      <Card title="Where to get each export">
        <div className="grid grid-2" style={{ gap: 24 }}>
          {GUIDES.map((g) => (
            <div key={g.name}>
              <h3 style={{ fontSize: 14 }}>{g.name} <span className="faint" style={{ fontWeight: 400 }}>· {g.file}</span></h3>
              <ol className="steps" style={{ marginTop: 10 }}>
                {g.steps.map((s, i) => (
                  <li key={i}>
                    <span className="step-n">{i + 1}</span>
                    <span className="muted">{s}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </Card>

      <Card flush title="Import history" actions={imports.length && isAdmin ? <ClearDataButton /> : undefined}>
        {imports.length === 0 ? (
          <p className="muted" style={{ padding: "0 20px 20px" }}>Nothing imported yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>File</th><th>Type</th><th>Covers</th><th className="num">Rows</th><th className="num">New</th><th className="num">Updated</th><th>Imported</th></tr></thead>
              <tbody>
                {imports.map((i) => (
                  <tr key={i._id}>
                    <td>{i.filename}</td>
                    <td><Pill>{i.kind === "inventory" ? "Inventory" : i.kind.toUpperCase()}</Pill></td>
                    <td className="muted">{i.minDate && i.maxDate ? `${longDate(i.minDate)} – ${longDate(i.maxDate)}` : "—"}</td>
                    <td className="num">{i.rows.toLocaleString()}</td>
                    <td className="num">{i.inserted.toLocaleString()}</td>
                    <td className="num">{i.updated.toLocaleString()}</td>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{longDate(i.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
