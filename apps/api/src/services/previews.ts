import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import { log } from "../lib/log.js";

const run = promisify(execFile);
const MAX_PAGES = 10;

/**
 * Turns a PDF's first pages into images, so reviewers never open an untrusted PDF and phones can show it.
 * Returns null if the file cannot be rendered; the reviewer can still download it.
 */
export async function renderPages(pdfPath: string, dir: string): Promise<{ pageCount: number; pages: Buffer[] } | null> {
  try {
    const { stdout } = await run("pdfinfo", [pdfPath], { timeout: 10_000 });
    const pageCount = Number(/^Pages:\s+(\d+)/m.exec(stdout)?.[1]);
    // -scale-to fixes the longest side, so a page that claims to be huge cannot use up the memory.
    await run("pdftoppm", ["-jpeg", "-scale-to", "1600", "-l", String(MAX_PAGES), pdfPath, path.join(dir, "page")], { timeout: 60_000 });
    const files = (await fs.promises.readdir(dir))
      .filter((f) => /^page-\d+\.jpg$/.test(f))
      .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    if (!pageCount || files.length === 0) return null;
    return { pageCount, pages: await Promise.all(files.map((f) => fs.promises.readFile(path.join(dir, f)))) };
  } catch (error) {
    log.warn("[PREVIEW] could not render the PDF:", error);
    return null;
  }
}
