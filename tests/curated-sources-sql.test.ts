import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  asUser,
  createMigratedDb,
  seedWorkspace,
  type MigratedDb,
} from "./support/pg-harness";

let db: MigratedDb;

beforeAll(async () => {
  db = await createMigratedDb();
}, 180_000);

afterAll(async () => {
  await db.close();
});

describe("Curated Source Monitoring migration (Channel 3)", () => {
  it("stores source_kind, category_tier, priority, check_method, sha256 digest, and consecutive_failures with check constraints", async () => {
    const ws = await seedWorkspace(db, "channel3-curated");
    await db.query("insert into public.profiles(id) values($1)", [ws.adminId]);

    const id = await asUser(db, ws.adminId, async () => {
      const { rows } = await db.query<{ id: string }>(
        `insert into public.rss_sources
           (client_id, source_name, feed_url, source_kind, category_tier, priority, check_method, active)
         values ($1, 'Meta Marketing API changelog', 'https://developers.facebook.com/docs/marketing-api/marketing-api-changelog', 'page', 'A', 'highest', 'sha256', false)
         returning id`,
        [ws.clientId],
      );
      return rows[0]?.id;
    });
    expect(id).toBeTruthy();

    // Rejects invalid category_tier
    await expect(
      asUser(db, ws.adminId, () =>
        db.query(
          `insert into public.rss_sources
             (client_id, source_name, feed_url, category_tier)
           values ($1, 'Bad tier', 'https://example.com/feed.xml', 'Z')`,
          [ws.clientId],
        ),
      ),
    ).rejects.toThrow();

    // Rejects negative consecutive_failures
    await expect(
      db.query(
        "update public.rss_sources set consecutive_failures = -1 where id = $1",
        [id],
      ),
    ).rejects.toThrow();
  });
});
