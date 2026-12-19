import { gunzipSync } from "node:zlib";

export class UploadError extends Error {}

export const MAX_UNPACKED_BYTES = 100 * 1024 * 1024;

// Billing exports often arrive gzipped (AWS CUR always does). Files are recognised by their gzip header,
// not their name, and the unpacked size is capped so a small upload can't expand without limit.
export function decodeUpload(
  bytes: Uint8Array,
  filename: string,
  maxBytes: number = MAX_UNPACKED_BYTES,
): { text: string; filename: string } {
  const gzipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!gzipped) {
    if (/\.gz$/i.test(filename)) throw new UploadError(`${filename} isn't a valid gzip file.`);
    return { text: new TextDecoder().decode(bytes), filename };
  }
  let out: Buffer;
  try {
    out = gunzipSync(bytes, Number.isFinite(maxBytes) ? { maxOutputLength: maxBytes } : {});
  } catch (err) {
    if ((err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") {
      throw new UploadError(`${filename} unpacks to more than ${Math.round(maxBytes / 1048576)} MB. Split the export, or load it with npm run import.`);
    }
    throw new UploadError(`${filename} couldn't be decompressed.`);
  }
  return { text: new TextDecoder().decode(out), filename: filename.replace(/\.gz$/i, "") };
}
