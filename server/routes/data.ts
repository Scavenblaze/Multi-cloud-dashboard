import { Router, type Request, type Response } from "express";
import multer from "multer";
import { getCurrentUser, requireAdmin } from "../../lib/auth";
import { clearAllData, loadSampleData } from "../../lib/demo";
import { importCsv, ImportError } from "../../lib/ingest";
import { isDbConfigured } from "../../lib/mongodb";
import { generateSampleData } from "../../lib/sample";
import { decodeUpload, UploadError } from "../../lib/upload";
import { HttpError, route } from "../http";

export const dataRouter = Router();

/** Replaces everything with 90 days of made-up spend, budgets included. */
dataRouter.post(
  "/data/sample",
  route(async (_req, res) => {
    await requireAdmin();
    await loadSampleData();
    res.json({ ok: true });
  }),
);

/** Deletes every cost record, resource, import, budget and alert. Accounts and settings stay. */
dataRouter.delete(
  "/data",
  route(async (_req, res) => {
    await requireAdmin();
    await clearAllData();
    res.json({ ok: true });
  }),
);

// Vercel caps a function's request body at 4.5 MB, so the same cap applies everywhere; bigger exports can be
// gzipped (a .csv.gz is unzipped here) or loaded with `npm run import`.
const MAX_FILE_BYTES = 4.5 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 20 }, defParamCharset: "utf8" }).any();

function parseUpload(req: Request, res: Response) {
  return new Promise<Express.Multer.File[]>((resolve, reject) =>
    upload(req, res, (err: unknown) => {
      if (!err) return resolve(((req.files as Express.Multer.File[] | undefined) ?? []).filter((f) => f.fieldname === "file"));
      if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
        return reject(new HttpError(413, "Each file can be at most 4.5 MB. Compress it with gzip, split the export, or load it with npm run import."));
      }
      reject(new HttpError(400, "Expected multipart/form-data with a `file` field."));
    }),
  );
}

/** Imports one or more billing or inventory CSVs (optionally gzipped). The kind of each file is detected. */
dataRouter.post(
  "/import",
  route(async (req, res) => {
    if (!isDbConfigured()) throw new HttpError(503, "MONGODB_URI is not configured.");
    const user = await getCurrentUser();
    if (user?.role !== "admin") throw new HttpError(user ? 403 : 401, "Only admins can import data.");
    // Checked before the body is read, so nobody else can make the server buffer an upload.
    if (!req.is("multipart/form-data")) throw new HttpError(400, "Expected multipart/form-data with a `file` field.");
    const files = await parseUpload(req, res);
    if (!files.length) throw new HttpError(400, "No file uploaded.");
    try {
      const results = [];
      for (const file of files) {
        const { text, filename } = decodeUpload(file.buffer, file.originalname);
        results.push(await importCsv(text, filename));
      }
      res.json(results.length === 1 ? results[0] : { results });
    } catch (err) {
      if (err instanceof ImportError || err instanceof UploadError) throw new HttpError(422, err.message);
      console.error("[import]", err);
      throw new HttpError(500, "Import failed. See the function logs.");
    }
  }),
);

const SAMPLES = {
  aws: "aws-cur.csv",
  gcp: "gcp-billing-export.csv",
  azure: "azure-cost-export.csv",
  inventory: "resource-inventory.csv",
} as const;

/** Downloads one of the sample exports, generated on the fly, to try the uploader with. */
dataRouter.get("/sample/:file", (req, res) => {
  const file = String(req.params.file);
  if (!Object.hasOwn(SAMPLES, file)) {
    res.status(404).json({ error: "Not found." });
    return;
  }
  const key = file as keyof typeof SAMPLES;
  res
    .set({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${SAMPLES[key]}"`,
      "Cache-Control": "no-store",
    })
    .send(generateSampleData()[key]);
});
