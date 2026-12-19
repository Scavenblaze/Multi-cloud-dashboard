import { NextResponse } from "next/server";
import { importCsv, ImportError } from "@/lib/ingest";
import { isDbConfigured } from "@/lib/mongodb";
import { getCurrentUser } from "@/lib/auth";
import { decodeUpload, UploadError } from "@/lib/upload";

export const maxDuration = 300;

function crossSite(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

export async function POST(req: Request) {
  if (crossSite(req)) return NextResponse.json({ error: "Cross-site requests aren't allowed." }, { status: 403 });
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
    for (const file of files) {
      const { text, filename } = decodeUpload(new Uint8Array(await file.arrayBuffer()), file.name);
      results.push(await importCsv(text, filename));
    }
    return NextResponse.json(results.length === 1 ? results[0] : { results });
  } catch (err) {
    if (err instanceof ImportError || err instanceof UploadError) return NextResponse.json({ error: err.message }, { status: 422 });
    console.error(err);
    return NextResponse.json({ error: "Import failed. See the function logs." }, { status: 500 });
  }
}
