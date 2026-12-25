import { env } from "./env.js"; // first: validates the environment before anything uses it
import express, { Request, Response } from "express";
import cors from "cors";
import { MulterError } from "multer";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { prisma } from "@provenance/db";
import { startAnalysisQueue, stopAnalysisQueue } from "./services/analysis-queue.js";
import { recordSecurityEvent } from "./services/security-logger.js";
import { checkRasterizerAvailability } from "./services/pdf-rasterizer.js";
import { flushLogs, log, logRequests } from "./lib/log.js";
import { visitorAddress } from "./middleware/visitor.js";
import { MOUNTS, openApiDocument } from "./openapi.js";
import { startAlerts } from "./services/alerts.js";
import { startCheckpoints } from "./services/checkpoints.js";
import { startReminders } from "./services/reminders.js";
import { startCleanUp } from "./services/retention.js";

const app = express();


// Trust first proxy (reverse proxy / load balancer like Nginx, Cloudflare, Render, AWS ALB)
app.set("trust proxy", 1);
app.use(visitorAddress);
app.use(logRequests);

const allowedOrigins = env.CORS_ORIGIN
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      // For disallowed origins, omit Access-Control-Allow-Origin so the browser enforces the block
      return callback(null, false);
    },
    credentials: true,
  })
);

// The refresh cookie is SameSite=None in production, so these two cookie-only endpoints
// must refuse cross-site browser requests themselves (CORS alone does not stop the POST).
app.use(["/auth/refresh", "/auth/logout"], (req: Request, res: Response, next) => {
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.includes(origin)) {
    res.status(403).json({ error: "Cross-site request refused" });
    return;
  }
  next();
});

app.use(cookieParser());
app.use("/issuer/credentials/bulk", express.json({ limit: "1mb" })); // a file of 500 rows is over the usual 100 kB
app.use(express.json());
// Express 5 leaves req.body undefined when nothing was sent; routes destructure it to validate.
app.use((req, _res, next) => {
  req.body ??= {};
  next();
});

// Production HTTP Security Headers for Express API
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  next();
});

// Basic rate limiting on auth endpoints (100 requests per 15 minutes) with security event notification
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  // Every page load refreshes; counting those would sign out offices that share one IP.
  skip: (req) => req.path === "/refresh",
  message: { error: "Too many requests from this IP, please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, _next, options) => {
    recordSecurityEvent({
      req,
      action: "rate_limit_exceeded",
      severity: "warning",
      targetType: "auth_endpoint",
      metadata: { limit: options.max, windowMs: options.windowMs },
    });
    res.status(options.statusCode).json(options.message);
  },
});

app.use("/auth", authLimiter);
for (const [path, router] of MOUNTS) app.use(path, router);

let openApi: ReturnType<typeof openApiDocument> | undefined;
app.get("/openapi.json", (_req: Request, res: Response) => {
  res.json((openApi ??= openApiDocument()));
});

app.get("/health", async (_req: Request, res: Response) => {
  try {
    // Verify database connectivity using Prisma
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: "ok", db: "connected" });
  } catch (error) {
    log.error("Health check database error:", error);
    res.status(500).json({
      status: "error",
      message: "Service unavailable",
    });
  }
});

// Global error handler: never leak internal stack traces or filesystem paths to unauthenticated callers
app.use((err: any, _req: Request, res: Response, _next: express.NextFunction) => {
  if (err instanceof MulterError) {
    const tooBig = err.code === "LIMIT_FILE_SIZE";
    res.status(tooBig ? 413 : 400).json({ error: tooBig ? "The file is too large. The limit is 10 MB." : "Invalid file upload" });
    return;
  }
  // Body-parser style client errors (malformed JSON, body too large) are the caller's fault, not ours.
  if (err.status >= 400 && err.status < 500) {
    res.status(err.status).json({ error: "The request could not be read" });
    return;
  }
  log.error("Unhandled application error:", err);
  res.status(500).json({ error: "Internal server error" });
});

// Tests import the app and pick their own port.
if (require.main === module) {
  const server = app.listen(env.PORT, (err) => {
    if (err) throw err; // Express 5 reports listen failures (e.g. port in use) here
    log.info(`API server running on port ${env.PORT}`);
    startAnalysisQueue();
    startCleanUp();
    startReminders();
    startCheckpoints();
    startAlerts();
    const rast = checkRasterizerAvailability();
    if (!rast.available) {
      log.warn("No PDF rasterizer found (neither 'pdftoppm' nor 'sips' is in PATH). PDF visual analysis and OCR fallback will fail.");
    } else {
      log.info(`PDF rasterization engine active: ${rast.engine}`);
    }
  });

  // On deploy: finish open requests and running analyses, but leave before the host kills us (usually 30 s).
  // Anything unfinished is picked up again after the restart.
  process.once("SIGTERM", async () => {
    setTimeout(() => process.exit(0), 25_000).unref();
    await Promise.all([new Promise((resolve) => server.close(resolve)), stopAnalysisQueue()]);
    await Promise.all([prisma.$disconnect(), flushLogs()]);
    process.exit(0);
  });
}

export default app;
