import { connection, NextResponse } from "next/server";
import { runAlertChecks } from "@/lib/alerts";

export const maxDuration = 60;

// Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; production refuses to run without a secret.
export async function GET(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (secret ? req.headers.get("authorization") !== `Bearer ${secret}` : process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runAlertChecks();
    console.info("[cron] alert checks", JSON.stringify(result));
    return NextResponse.json(result);
  } catch (err) {
    console.error("[cron] failed", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
