import { Suspense } from "react";
import { connection } from "next/server";
import { getRecentImports } from "@/lib/queries";
import { isDbConfigured } from "@/lib/mongodb";
import { longDate } from "@/lib/format";
import { Card, PageHead, Skeleton } from "@/components/ui";
import { SetupNeeded } from "@/components/DataGuard";
import { ClearDataButton, LoadSampleButton } from "@/components/ActionButtons";
import { Uploader } from "@/components/Uploader";

export default function ImportPage() {
  return (
    <>
      <PageHead title="Import data" description="Each provider's export is converted into one normalized MongoDB schema at daily grain." />
      <Suspense fallback={<Skeleton height={400} />}>
        <ImportContent />
      </Suspense>
    </>
  );
}

const FORMATS = [
  ["AWS", "Cost and Usage Report (legacy CUR or CUR 2.0) CSV", "lineItem/UnblendedCost, lineItem/UsageStartDate, lineItem/ProductCode, resourceTags/user:team"],
  ["Google Cloud", "Billing export to BigQuery, saved as CSV", "service.description, sku.description, usage_start_time, cost, credits, labels"],
  ["Azure", "Cost Management export (actual or amortized)", "Date, MeterCategory, CostInBillingCurrency, ResourceId, Tags"],
  ["Inventory", "Utilization snapshot for rightsizing", "provider, resource_id, resource_type, size, vcpus, state, avg_cpu_pct_14d, max_cpu_pct_14d"],
];

async function ImportContent() {
  await connection();
  if (!isDbConfigured()) return <SetupNeeded />;
  const imports = await getRecentImports(12);
  return (
    <div className="stack">
      <Card title="Upload billing exports">
        <Uploader />
      </Card>

      <div className="grid grid-2">
        <Card title="Sample data" subtitle="90 days of realistic billing across three clouds, generated in each provider's real export format.">
          <div className="actions">
            <LoadSampleButton />
            <ClearDataButton />
          </div>
          <p className="small muted">Loading the sample replaces all cost records, inventory and alert history. Or download the CSVs and upload them above:</p>
          <div className="actions small">
            <a href="/api/sample/aws" download>aws-cur.csv</a>
            <a href="/api/sample/gcp" download>gcp-billing-export.csv</a>
            <a href="/api/sample/azure" download>azure-cost-export.csv</a>
            <a href="/api/sample/inventory" download>resource-inventory.csv</a>
          </div>
        </Card>
        <Card title="Supported formats" subtitle="Header names are matched case-insensitively, with common aliases.">
          <table>
            <tbody>
              {FORMATS.map(([p, d, cols]) => (
                <tr key={p}>
                  <td><strong>{p}</strong></td>
                  <td>
                    <div>{d}</div>
                    <div className="mono muted">{cols}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Recent imports">
        {imports.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Nothing imported yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>When</th><th>File</th><th>Type</th><th className="num">Rows</th><th className="num">New</th><th className="num">Updated</th><th>Usage dates</th></tr></thead>
              <tbody>
                {imports.map((i) => (
                  <tr key={i._id}>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{i.createdAt.toISOString().slice(0, 16).replace("T", " ")}</td>
                    <td>{i.filename}</td>
                    <td><span className="badge">{i.kind}</span></td>
                    <td className="num">{i.rows.toLocaleString()}</td>
                    <td className="num">{i.inserted.toLocaleString()}</td>
                    <td className="num">{i.updated.toLocaleString()}</td>
                    <td className="muted">{i.minDate && i.maxDate ? `${longDate(i.minDate)} – ${longDate(i.maxDate)}` : "—"}</td>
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
