import { connection } from "next/server";
import { generateSampleData } from "@/lib/sample";

const FILES = {
  aws: "aws-cur.csv",
  gcp: "gcp-billing-export.csv",
  azure: "azure-cost-export.csv",
  inventory: "resource-inventory.csv",
} as const;

export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  await connection();
  const { file } = await ctx.params;
  if (!Object.hasOwn(FILES, file)) return new Response("Not found", { status: 404 });
  const key = file as keyof typeof FILES;
  const csv = generateSampleData()[key];
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${FILES[key]}"`,
      "Cache-Control": "no-store",
    },
  });
}
