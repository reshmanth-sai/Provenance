import fs from "fs";
import path from "path";
import crypto from "crypto";
import { AwsClient } from "aws4fetch";
import { fileTypeFromBuffer } from "file-type";
import { env } from "../env.js";

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

/** The upload itself is unacceptable, as opposed to storage being unavailable. */
export class InvalidFileError extends Error {}

export interface ValidatedFile {
  storageKey: string;
  rawFileHash: string;
  mimeType: string;
  originalName: string;
  size: number;
}

/**
 * Resolves the root uploads directory based on STORAGE_DIR / UPLOADS_DIR env vars
 * or by locating the project storage/uploads directory relative to process.cwd().
 */
export function getUploadsDir(): string {
  if (process.env.STORAGE_DIR) {
    return path.resolve(process.env.STORAGE_DIR);
  }
  if (process.env.UPLOADS_DIR) {
    return path.resolve(process.env.UPLOADS_DIR);
  }

  const candidates = [
    path.resolve(process.cwd(), "../../storage/uploads"),
    path.resolve(process.cwd(), "storage/uploads"),
    path.resolve(process.cwd(), "../storage/uploads"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  if (process.cwd().endsWith("apps/api") || process.cwd().endsWith("apps/api/")) {
    return path.resolve(process.cwd(), "../../storage/uploads");
  }
  return path.resolve(process.cwd(), "storage/uploads");
}

/** Reads the first bytes instead of trusting the name, and refuses anything but the kinds of file we take. */
export async function checkFile(buffer: Buffer) {
  const detectedType = await fileTypeFromBuffer(buffer);

  if (!detectedType || !ALLOWED_MIME_TYPES.has(detectedType.mime)) {
    throw new InvalidFileError(
      `Invalid file signature or unsupported MIME type: ${detectedType?.mime || "unknown"}. Allowed: PDF, JPEG, PNG, WEBP.`
    );
  }

  // 10MB limit enforcement
  const MAX_SIZE = 10 * 1024 * 1024;
  if (buffer.length > MAX_SIZE) {
    throw new InvalidFileError("File size exceeds the 10MB limit.");
  }
  return detectedType;
}

export async function validateAndStoreFile(
  buffer: Buffer,
  originalFilename: string
): Promise<ValidatedFile> {
  const detectedType = await checkFile(buffer);

  // Compute SHA-256 of the raw uploaded bytes
  const rawFileHash = crypto.createHash("sha256").update(buffer).digest("hex");

  // Generate random UUID key for disk storage
  const storageUuid = crypto.randomUUID();
  const extension = detectedType.ext;
  const storageKey = `${storageUuid}.${extension}`;

  await putObject(storageKey, buffer, detectedType.mime);

  return {
    storageKey,
    rawFileHash,
    mimeType: detectedType.mime,
    originalName: originalFilename,
    size: buffer.length,
  };
}

// Any S3-compatible bucket (R2, S3, Neon, MinIO) when configured; a local folder otherwise.
const s3 = env.S3_BUCKET
  ? new AwsClient({
      accessKeyId: env.S3_ACCESS_KEY_ID!,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
      region: env.S3_REGION,
      service: "s3",
      retries: 3,
    })
  : null;

async function s3Request(client: AwsClient, method: string, key: string, init: RequestInit = {}): Promise<Response> {
  const url = `${env.S3_ENDPOINT!.replace(/\/+$/, "")}/${env.S3_BUCKET}/${encodeURIComponent(key)}`;
  const res = await client.fetch(url, { method, signal: AbortSignal.timeout(30_000), ...init });
  if (!res.ok && res.status !== 404) throw new Error(`Storage ${method} failed with HTTP ${res.status}`);
  return res;
}

const localPath = (key: string) => path.join(getUploadsDir(), path.basename(key));

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  if (s3) {
    const res = await s3Request(s3, "PUT", key, { body: new Uint8Array(body), headers: { "content-type": contentType } });
    if (!res.ok) throw new Error(`Storage bucket "${env.S3_BUCKET}" not found`);
    return;
  }
  await fs.promises.mkdir(getUploadsDir(), { recursive: true });
  await fs.promises.writeFile(localPath(key), body);
}

/** The stored file, or null if it does not exist. Throws if storage cannot be reached. */
export async function getObject(key: string): Promise<Buffer | null> {
  if (s3) {
    const res = await s3Request(s3, "GET", key);
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  }
  return fs.promises.readFile(localPath(key)).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
}

export async function deleteObject(key: string): Promise<void> {
  if (s3) await s3Request(s3, "DELETE", key);
  else await fs.promises.rm(localPath(key), { force: true });
}
