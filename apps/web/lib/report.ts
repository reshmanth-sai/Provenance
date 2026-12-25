const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

// Downloaded only when a DSN is set.
const sentry = dsn
  ? import("@sentry/browser").then((Sentry) => {
      Sentry.init({
        dsn,
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
        beforeSend(event) {
          // Addresses can carry a sign-in token after the #, and breadcrumbs repeat them.
          delete event.request;
          delete event.user;
          delete event.breadcrumbs;
          return event;
        },
      });
      return Sentry;
    })
  : null;

/** Uncaught errors are reported by themselves; this is for errors a page has already caught. */
export function reportError(error: unknown): void {
  console.error(error);
  sentry?.then((s) => s.captureException(error)).catch(() => {});
}
