import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import * as Sentry from "@sentry/node";
import type { NextFunction, Request, Response } from "express";
import pino from "pino";
import { env } from "../env.js";

if (env.SENTRY_DSN) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    // By default Sentry collects bodies, cookies and headers: here that means passwords and sessions.
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, databaseQueryData: false },
    beforeSend(event) {
      delete event.request;
      delete event.user;
      delete event.breadcrumbs;
      return event;
    },
  });
}

const request = new AsyncLocalStorage<{ reqId: string }>();

const logger = pino({
  level: env.LOG_LEVEL ?? (env.NODE_ENV === "test" ? "warn" : "info"),
  base: undefined,
  mixin: () => ({ ...request.getStore() }), // a copy, because pino writes the line's fields into it
});

type Level = "info" | "warn" | "error";

/** Strings become the message, an Error becomes `err`, and a plain object becomes fields. */
const write = (level: Level) => (...args: unknown[]): void => {
  const err = args.find((a) => a instanceof Error);
  const fields = args.find((a): a is object => typeof a === "object" && a !== null && a !== err);
  const msg = args.filter((a) => a !== err && a !== fields).map(String).join(" ");
  if (err && level === "error") Sentry.captureException(err, { extra: { msg, ...request.getStore() } });
  logger[level]({ ...fields, ...(err !== undefined && { err }) }, msg);
};

/**
 * JSON lines, called like console: log.error("What failed:", error). Every line written while handling a
 * request carries its id, and log.error also reports to Sentry when SENTRY_DSN is set.
 */
export const log = { info: write("info"), warn: write("warn"), error: write("error") };

/** Waits for reports still being sent, before the process exits. */
export const flushLogs = () => Sentry.flush(2000);

/** One line per request. The query string is left out because it can hold personal data. */
export function logRequests(req: Request, res: Response, next: NextFunction): void {
  const reqId = crypto.randomUUID();
  const start = performance.now();
  const path = req.path;
  res.setHeader("X-Request-Id", reqId);
  res.on("finish", () => {
    if (path === "/health") return;
    log.info({ reqId, method: req.method, path, status: res.statusCode, ms: Math.round(performance.now() - start), userId: req.user?.id }, "request");
  });
  request.run({ reqId }, next);
}
