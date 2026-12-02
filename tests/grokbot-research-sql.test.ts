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

describe("Grokbot Research Core migration & RLS", () => {
  it("enforces workspace isolation and admin-only writes on research_prompts", async () => {
    const wsA = await seedWorkspace(db, "grokbot-prompts-a");
    const wsB = await seedWorkspace(db, "grokbot-prompts-b");
    await db.query("insert into public.profiles(id) values($1),($2),($3),($4)", [
      wsA.adminId,
      wsA.drafterId,
      wsB.adminId,
      wsB.drafterId,
    ]);

    const promptId = await asUser(db, wsA.adminId, async () => {
      const { rows } = await db.query<{ id: string }>(
        `insert into public.research_prompts
           (client_id, prompt_key, title, body, lookback_days, collector_categories, created_by_user_id)
         values ($1, 'perf-marketing-advertising', 'Performance Marketing', 'Research Meta Ads and Google Ads updates and experiments.', 7, array['A','B'], $2)
         returning id`,
        [wsA.clientId, wsA.adminId],
      );
      return rows[0]?.id;
    });
    expect(promptId).toBeTruthy();

    // Member in wsA can read
    const memberRead = await asUser(db, wsA.drafterId, async () => {
      const { rows } = await db.query<{ prompt_key: string }>(
        "select prompt_key from public.research_prompts where client_id = $1",
        [wsA.clientId],
      );
      return rows.map((r) => r.prompt_key);
    });
    expect(memberRead).toEqual(["perf-marketing-advertising"]);

    // Member in wsA cannot create a prompt
    await expect(
      asUser(db, wsA.drafterId, () =>
        db.query(
          `insert into public.research_prompts
             (client_id, prompt_key, title, body, created_by_user_id)
           values ($1, 'blocked-prompt', 'Blocked', 'Not allowed for non-admin users.', $2)`,
          [wsA.clientId, wsA.drafterId],
        ),
      ),
    ).rejects.toThrow();

    // Admin in wsB cannot see wsA prompts
    const crossTenant = await asUser(db, wsB.adminId, async () => {
      const { rows } = await db.query<{ id: string }>(
        "select id from public.research_prompts where id = $1",
        [promptId],
      );
      return rows;
    });
    expect(crossTenant).toHaveLength(0);
  });

  it("supports additive lens/provenance/verdict columns and append-only research_finding_feedback", async () => {
    const ws = await seedWorkspace(db, "grokbot-feedback");
    await db.query("insert into public.profiles(id) values($1),($2)", [
      ws.adminId,
      ws.drafterId,
    ]);
    await asUser(db, ws.adminId, () =>
      db.query(
        "select public.save_research_settings($1, 0, 'Research performance marketing and CRM changes.', 7, false)",
        [ws.clientId],
      ),
    );

    const { rows: runRows } = await db.query<{ id: string }>(
      "insert into public.research_runs(client_id,triggered_by_user_id,trigger_type,status,lock_key,started_at) values($1,$2,'manual','running','rss_collect',now()) returning id",
      [ws.clientId, ws.adminId],
    );
    const { rows: briefRows } = await db.query<{ id: string }>(
      "insert into public.research_briefings(client_id,run_id,request_key,created_by,revision,outcome) values($1,$2,gen_random_uuid(),$3,1,'success') returning id",
      [ws.clientId, runRows[0].id, ws.adminId],
    );
    const { rows: findingRows } = await db.query<{ id: string }>(
      `insert into public.research_findings
         (client_id, briefing_id, payload, fingerprint, prompt_key, primary_lens, secondary_lenses, provenance, verification_verdict, action_status)
       values ($1, $2, '{"title":"Test"}'::jsonb, 'fp-1', 'ghl-agency-fulfillment', 'implementation', array['strategic'], 'web_monitored', 'supported', 'pending')
       returning id`,
      [ws.clientId, briefRows[0].id],
    );
    const findingId = findingRows[0].id;

    // Admin can append feedback with idempotency key
    await asUser(db, ws.adminId, async () => {
      await db.query(
        `insert into public.research_finding_feedback
           (client_id, finding_id, action, note, actor_user_id, idempotency_key)
         values ($1, $2, 'reject', 'Already covered internally', $3, 'idem-1')`,
        [ws.clientId, findingId, ws.adminId],
      );
    });

    // Duplicate idempotency key is rejected
    await expect(
      asUser(db, ws.adminId, () =>
        db.query(
          `insert into public.research_finding_feedback
             (client_id, finding_id, action, actor_user_id, idempotency_key)
           values ($1, $2, 'reject', $3, 'idem-1')`,
          [ws.clientId, findingId, ws.adminId],
        ),
      ),
    ).rejects.toThrow();

    // Append-only: authenticated users cannot delete feedback rows
    await expect(
      asUser(db, ws.adminId, () =>
        db.query(
          "delete from public.research_finding_feedback where finding_id = $1",
          [findingId],
        ),
      ),
    ).rejects.toThrow();
  });
});
