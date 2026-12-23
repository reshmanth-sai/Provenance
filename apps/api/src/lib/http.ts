import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { log } from "./log.js";

/** Thrown inside a transaction to roll it back and answer with an HTTP error. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function sendError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  // Two requests racing past an existence check hit the unique index instead.
  if ((error as { code?: string })?.code === "P2002") {
    res.status(409).json({ error: "That record already exists" });
    return;
  }
  log.error(fallback, error);
  res.status(500).json({ error: fallback });
}

/** Rejects a bad body with 400 and replaces req.body with the parsed value, so unknown keys never reach a handler. */
export function validateBody(schema: z.ZodType) {
  const handler = (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0].message });
      return;
    }
    req.body = parsed.data;
    next();
  };
  return Object.assign(handler, { bodySchema: schema }); // read by openapi.ts
}
