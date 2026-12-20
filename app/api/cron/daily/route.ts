import { timingSafeEqual } from "node:crypto";
import { connection, NextResponse } from "next/server";
import { runAlertChecks } from "@/lib/alerts";

export const maxDuration = 60;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return !process.env.VERCEL;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; deployments on Vercel refuse to run without a secret.
export async function GET(req: Request) {
  await connection();
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await runAlertChecks({ daily: true });
    console.info("[cron] alert checks", JSON.stringify(result));
    return NextResponse.json(result);
  } catch (err) {
    console.error("[cron] failed", err);
    return NextResponse.json({ error: "Alert checks failed. See the function logs." }, { status: 500 });
  }
}
