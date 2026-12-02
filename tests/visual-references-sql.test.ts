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

describe("Visual Reference Library migration & RLS", () => {
  it("allows workspace admins to insert/update and isolates records across accounts", async () => {
    const wsA = await seedWorkspace(db, "visual-ref-a");
    const wsB = await seedWorkspace(db, "visual-ref-b");
    await db.query("insert into public.profiles(id) values($1),($2),($3),($4)", [
      wsA.adminId,
      wsA.drafterId,
      wsB.adminId,
      wsB.drafterId,
    ]);

    const insertedId = await asUser(db, wsA.adminId, async () => {
      const { rows } = await db.query<{ id: string }>(
        `insert into public.visual_references
           (client_id, title, filename, mime_type, file_size_bytes, content_hash, layout_archetype, style_profile_json, created_by_user_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
         returning id`,
        [
          wsA.clientId,
          "Clean Split Diagram",
          "split.png",
          "image/png",
          42_000,
          "abc123",
          "split_comparison",
          JSON.stringify({ composition: "Left vs right visual contrast" }),
          wsA.adminId,
        ],
      );
      return rows[0]?.id;
    });
    expect(insertedId).toBeTruthy();

    // Non-admin member in wsA can read active reference
    const visibleToMember = await asUser(db, wsA.drafterId, async () => {
      const { rows } = await db.query<{ id: string }>(
        "select id from public.visual_references where client_id = $1",
        [wsA.clientId],
      );
      return rows.map((r) => r.id);
    });
    expect(visibleToMember).toEqual([insertedId]);

    // Non-admin member in wsA cannot insert a visual reference
    await expect(
      asUser(db, wsA.drafterId, () =>
        db.query(
          `insert into public.visual_references
             (client_id, title, filename, mime_type, file_size_bytes, content_hash, layout_archetype, style_profile_json, created_by_user_id)
           values ($1, 'Blocked', 'x.png', 'image/png', 1000, 'hash', 'other', '{}'::jsonb, $2)`,
          [wsA.clientId, wsA.drafterId],
        ),
      ),
    ).rejects.toThrow();

    // Admin in wsB cannot read wsA visual references
    const crossTenant = await asUser(db, wsB.adminId, async () => {
      const { rows } = await db.query<{ id: string }>(
        "select id from public.visual_references where id = $1",
        [insertedId],
      );
      return rows;
    });
    expect(crossTenant).toHaveLength(0);

    // Admin in wsA can pause and archive
    await asUser(db, wsA.adminId, async () => {
      await db.query(
        "update public.visual_references set active = false where id = $1",
        [insertedId],
      );
      const { rows } = await db.query<{ active: boolean }>(
        "select active from public.visual_references where id = $1",
        [insertedId],
      );
      expect(rows[0]?.active).toBe(false);
    });
  });
});
