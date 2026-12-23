import * as Sentry from "@sentry/nextjs";

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
    const { startBdTopoImportPurge } =
      await import("@/lib/cron/bd-topo-import-purge");
    startBdTopoImportPurge();
    const { startRevokedSessionsPurge } =
      await import("@/lib/cron/revoked-sessions-purge");
    startRevokedSessionsPurge();
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;
