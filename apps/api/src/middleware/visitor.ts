import crypto from "crypto";
import { isIP } from "net";
import type { NextFunction, Request, Response } from "express";
import { env } from "../env.js";

const digest = (value: string) => crypto.createHash("sha256").update(value).digest();

/**
 * Public pages are built on the web server, so its lookups all arrive from one address. With the shared
 * key it may say which visitor a lookup is for, so limits and security logs count people, not the server.
 */
export function visitorAddress(req: Request, _res: Response, next: NextFunction): void {
  const key = req.get("x-web-key");
  const ip = req.get("x-visitor-ip");
  if (env.WEB_SERVER_KEY && key && ip && isIP(ip) && crypto.timingSafeEqual(digest(key), digest(env.WEB_SERVER_KEY))) {
    Object.defineProperty(req, "ip", { value: ip });
  }
  next();
}
