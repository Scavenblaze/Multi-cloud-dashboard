import { NextResponse } from "next/server";
import { importCsv, ImportError } from "@/lib/ingest";
import { isDbConfigured } from "@/lib/mongodb";
import { getCurrentUser } from "@/lib/auth";

export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isDbConfigured()) return NextResponse.json({ error: "MONGODB_URI is not configured." }, { status: 503 });
  const user = await getCurrentUser();
  if (user?.role !== "admin") return NextResponse.json({ error: "Only admins can import data." }, { status: user ? 403 : 401 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data with a `file` field." }, { status: 400 });
  }
  const files = form.getAll("file").filter((f): f is File => typeof f !== "string");
  if (!files.length) return NextResponse.json({ error: "No file uploaded." }, { status: 400 });

  try {
    const results = [];
    for (const file of files) results.push(await importCsv(await file.text(), file.name));
    return NextResponse.json(results.length === 1 ? results[0] : { results });
  } catch (err) {
    if (err instanceof ImportError) return NextResponse.json({ error: err.message }, { status: 422 });
    console.error(err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Import failed" }, { status: 500 });
  }
}
