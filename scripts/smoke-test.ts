import { getOverview, getMonthToDate, getBreakdown } from "../lib/queries";
import { detectSpikes, getSpikeDrivers } from "../lib/anomalies";
import { getRecommendations } from "../lib/recommendations";
import { evaluateBudgets } from "../lib/budgets";
import { ymd } from "../lib/dates";
async function main() {
  const o = (await getOverview({ days: 90, provider: null }))!;
  console.log("range", ymd(o.from), ymd(o.to), "total", o.total.toFixed(0), "untagged", o.untagged.toFixed(0), "prev", o.previous);
  console.log("byProvider", o.byProvider.map((p) => `${p.provider}=${p.cost.toFixed(0)}`).join(" "));
  console.log("services", o.byService.slice(0, 5).map((s) => `${s.provider}/${s.service}=${s.cost.toFixed(0)}`).join(" "));
  console.log("teams", o.byTeam.map((t) => `${t.team}=${t.total.toFixed(0)}`).join(" "));
  console.log("daily points", o.daily.length, o.daily.at(-1));
  console.log("mtd", await getMonthToDate());
  const spikes = await detectSpikes({ from: o.from, to: o.to });
  for (const s of spikes) console.log("SPIKE", ymd(s.day), s.scope, s.key, s.cost.toFixed(0), "avg", s.avg7.toFixed(0), "+" + (s.pctAbove * 100).toFixed(0) + "%");
  const drivers = await getSpikeDrivers([...new Set(spikes.map((s) => s.day.getTime()))].map((t) => new Date(t)));
  console.log("drivers", [...drivers.entries()].map(([d, x]) => `${d}: ${x.map((y) => y.key + " +" + y.delta.toFixed(0)).join(", ")}`));
  const r = await getRecommendations();
  for (const i of r.items) console.log("REC", i.type, i.provider, i.name, i.action, "monthly", i.monthlyCost.toFixed(0), "save", i.monthlySavings.toFixed(0));
  const b = await evaluateBudgets();
  for (const e of b.evaluations) console.log("BUDGET", e.budget.name, e.budget.monthlyLimit, "mtd", e.mtd.toFixed(0), "fc", e.forecast.toFixed(0), e.status, e.crossed);
  const bd = (await getBreakdown("team", { days: 30, provider: null }))!;
  console.log("breakdown", bd.rows.map((x) => `${x.key} ${x.cost.toFixed(0)} wow=${x.wow?.toFixed(2)} spark=${x.spark.length}`));
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
