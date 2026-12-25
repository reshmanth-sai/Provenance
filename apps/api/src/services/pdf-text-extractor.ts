import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

const SCRIPT = `
const pdfParse = require("pdf-parse");
pdfParse(require("fs").readFileSync(process.argv[1]))
  .then((res) => process.stdout.write(res.text || ""))
  .catch(() => { process.exitCode = 1; });
`;

/** Extracts a PDF's text in a separate, memory-capped process, so a hostile file cannot take the API down. */
export async function extractTextFromPdf(filePath: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(process.execPath, ["--max-old-space-size=256", "-e", SCRIPT, filePath], {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
      timeout: 10000,
    });
    return stdout || null;
  } catch (_err) {
    return null;
  }
}
