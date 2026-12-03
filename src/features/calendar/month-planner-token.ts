import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { ProposedMonthSlot } from "./month-planner-schemas";

const PREVIEW_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

function getSigningSecret(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.OPENROUTER_API_KEY ||
    "virel-dev-month-plan-preview-secret"
  );
}

/**
 * Canonical SHA-256 fingerprint of a proposed slot's binding fields so approval can
 * verify that every committed slot came unaltered from the signed preview.
 */
export function computeSlotFingerprint(slot: ProposedMonthSlot): string {
  const canonical = JSON.stringify({
    date: slot.date,
    title: slot.title,
    angle: slot.angle,
    pillar: slot.pillar,
    cluster: slot.cluster,
    depthLevel: slot.depthLevel,
    funnelStage: slot.funnelStage,
    contentGoal: slot.contentGoal,
    postType: slot.postType,
    intendedReader: slot.intendedReader,
    primaryTakeaway: slot.primaryTakeaway,
    suggestedFormat: slot.suggestedFormat,
    sourceKind: slot.sourceKind,
    sourceId: slot.sourceId,
    sourceType: slot.sourceType,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex").slice(0, 24);
}

type PreviewTokenPayload = {
  v: 1;
  clientId: string;
  monthKey: string;
  previewId: string;
  exp: number;
  slotHashes: string[];
};

export function signMonthPlanPreview(params: {
  clientId: string;
  monthKey: string;
  previewId: string;
  slots: ProposedMonthSlot[];
  nowMs?: number;
}): string {
  const payload: PreviewTokenPayload = {
    v: 1,
    clientId: params.clientId,
    monthKey: params.monthKey,
    previewId: params.previewId,
    exp: (params.nowMs ?? Date.now()) + PREVIEW_TTL_MS,
    slotHashes: params.slots.map(computeSlotFingerprint),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSigningSecret())
    .update(encoded, "utf8")
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyMonthPlanPreview(params: {
  clientId: string;
  monthKey: string;
  previewId: string;
  previewToken: string;
  slots: ProposedMonthSlot[];
  nowMs?: number;
}): { ok: true } | { ok: false; reason: "invalid_token" | "expired" | "slot_mismatch" } {
  const parts = params.previewToken.split(".");
  if (parts.length !== 2) return { ok: false, reason: "invalid_token" };
  const [encoded, sig] = parts;
  if (!encoded || !sig) return { ok: false, reason: "invalid_token" };

  const expectedSig = createHmac("sha256", getSigningSecret())
    .update(encoded, "utf8")
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, reason: "invalid_token" };
  }

  let payload: PreviewTokenPayload;
  try {
    payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as PreviewTokenPayload;
  } catch {
    return { ok: false, reason: "invalid_token" };
  }

  if (
    payload.v !== 1 ||
    payload.clientId !== params.clientId ||
    payload.monthKey !== params.monthKey ||
    payload.previewId !== params.previewId ||
    !Array.isArray(payload.slotHashes)
  ) {
    return { ok: false, reason: "invalid_token" };
  }

  if (typeof payload.exp !== "number" || payload.exp < (params.nowMs ?? Date.now())) {
    return { ok: false, reason: "expired" };
  }

  // Every submitted slot must match an exact slot from the signed preview
  // (users may remove unwanted slots, but cannot alter or inject unpreviewed slots).
  const allowedHashes = new Set(payload.slotHashes);
  const seenSubmitted = new Set<string>();
  for (const slot of params.slots) {
    const fp = computeSlotFingerprint(slot);
    if (!allowedHashes.has(fp) || seenSubmitted.has(fp)) {
      return { ok: false, reason: "slot_mismatch" };
    }
    seenSubmitted.add(fp);
  }

  return { ok: true };
}
