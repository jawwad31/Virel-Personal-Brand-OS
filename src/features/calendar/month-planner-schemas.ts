import { z } from "zod";
import {
  CONTENT_GOALS,
  FUNNEL_STAGES,
  POST_TYPES,
} from "@/lib/ai/playbooks/taxonomies";
import { monthKeySchema } from "./schemas";

export const CALENDAR_CADENCES = ["weekdays", "daily", "three_per_week"] as const;
export type CalendarCadence = (typeof CALENDAR_CADENCES)[number];

export const DEPTH_LEVELS = ["accessible", "practitioner", "advanced"] as const;
export type DepthLevel = (typeof DEPTH_LEVELS)[number];

export const PROPOSED_SLOT_SOURCE_KINDS = ["content_bank", "pillar_led"] as const;
export type ProposedSlotSourceKind = (typeof PROPOSED_SLOT_SOURCE_KINDS)[number];

export const proposedMonthSlotSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().min(3).max(240),
  angle: z.string().trim().min(10).max(1_000),
  pillar: z.string().trim().min(1).max(240),
  cluster: z.string().trim().min(1).max(240),
  depthLevel: z.enum(DEPTH_LEVELS),
  funnelStage: z.enum(FUNNEL_STAGES),
  contentGoal: z.enum(CONTENT_GOALS),
  postType: z.enum(POST_TYPES),
  intendedReader: z.string().trim().min(2).max(400),
  primaryTakeaway: z.string().trim().min(5).max(700),
  suggestedFormat: z.string().trim().min(2).max(300),
  sourceKind: z.enum(PROPOSED_SLOT_SOURCE_KINDS),
  sourceId: z.string().uuid().nullable(),
  sourceType: z.enum(["founder_experience", "content_resource"]).nullable(),
  rationale: z.string().trim().min(3).max(600),
});

export type ProposedMonthSlot = z.infer<typeof proposedMonthSlotSchema>;

export const previewMonthPlanInputSchema = z.object({
  action: z.literal("preview"),
  monthKey: monthKeySchema,
  cadence: z.enum(CALENDAR_CADENCES).default("weekdays"),
  commercialPercent: z.number().int().min(0).max(40).default(15),
  monthlyFocus: z.string().trim().max(500).optional(),
  skipOccupiedDates: z.boolean().default(true),
});

export type PreviewMonthPlanInput = z.infer<typeof previewMonthPlanInputSchema>;

export const approveMonthPlanInputSchema = z.object({
  action: z.literal("approve"),
  monthKey: monthKeySchema,
  previewId: z.string().uuid(),
  previewToken: z.string().min(20).max(8_000),
  slots: z.array(proposedMonthSlotSchema).min(1).max(31),
});

export type ApproveMonthPlanInput = z.infer<typeof approveMonthPlanInputSchema>;

export const monthPlanRouteRequestSchema = z.discriminatedUnion("action", [
  previewMonthPlanInputSchema,
  approveMonthPlanInputSchema,
]);

export type MonthPlanPreviewResult = {
  previewId: string;
  previewToken: string;
  monthKey: string;
  targetDateCount: number;
  slots: ProposedMonthSlot[];
  strategySummary: string;
};

export type MonthPlanApproveResult = {
  previewId: string;
  monthKey: string;
  addedCount: number;
  alreadyCommittedCount: number;
  skippedCount: number;
  errors: string[];
};
