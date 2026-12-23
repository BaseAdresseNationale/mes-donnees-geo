import "server-only";
import { Cron } from "croner";
import { purgeRevokedSessions } from "@/lib/db/revoked-sessions";

const globalForCron = globalThis as unknown as {
  __revokedSessionsPurgeCron?: Cron;
};

export function startRevokedSessionsPurge(): void {
  if (globalForCron.__revokedSessionsPurgeCron) return;

  globalForCron.__revokedSessionsPurgeCron = new Cron(
    "15 3 * * *",
    {
      timezone: "Europe/Paris",
      unref: true,
      protect: true,
      catch: (error) => console.error("Revoked sessions purge failed", error),
    },
    async () => {
      const count = await purgeRevokedSessions();
      console.info("Revoked sessions purge completed", { deleted: count });
    },
  );
}
