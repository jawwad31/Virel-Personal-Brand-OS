import { z } from "zod";

export const VISUAL_REFERENCE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

export const VISUAL_REFERENCE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export type VisualReferenceMimeType = (typeof VISUAL_REFERENCE_MIME_TYPES)[number];

export const LAYOUT_ARCHETYPES = [
  "split_comparison",
  "system_diagram",
  "annotated_ui",
  "bold_stat_callout",
  "editorial_illustration",
  "carousel_sequence",
  "other",
] as const;

export type LayoutArchetype = (typeof LAYOUT_ARCHETYPES)[number];

export const LAYOUT_ARCHETYPE_LABELS: Record<LayoutArchetype, string> = {
  split_comparison: "Split Comparison",
  system_diagram: "System / Flow Diagram",
  annotated_ui: "Annotated UI / Sketch",
  bold_stat_callout: "Bold Stat / Poster",
  editorial_illustration: "Editorial Illustration",
  carousel_sequence: "Carousel Style",
  other: "Custom Visual",
};

export const visualStyleProfileSchema = z.object({
  composition: z.string().trim().min(1).max(600),
  background: z.string().trim().min(1).max(400),
  typography: z.string().trim().min(1).max(400),
  colorPalette: z.string().trim().min(1).max(300),
  visualElements: z.array(z.string().trim().min(1).max(200)).min(1).max(8),
  spacingAndDensity: z.string().trim().min(1).max(300),
  bestForPostTypes: z.array(z.string().trim().min(1).max(120)).min(1).max(6),
  avoidPatterns: z.array(z.string().trim().min(1).max(200)).max(6).default([]),
});

export type VisualStyleProfile = z.infer<typeof visualStyleProfileSchema>;

export const createVisualReferenceMetaSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(200),
  ownerNote: z.string().trim().max(600).default(""),
});

export const toggleVisualReferenceSchema = z.object({
  action: z.enum(["toggle", "archive"]),
  referenceId: z.string().uuid(),
  active: z.boolean().optional(),
});

export type VisualReferenceRecord = {
  id: string;
  clientId: string;
  title: string;
  filename: string;
  mimeType: VisualReferenceMimeType;
  fileSizeBytes: number;
  storagePath: string | null;
  previewUrl: string | null;
  ownerNote: string | null;
  layoutArchetype: LayoutArchetype;
  styleProfile: VisualStyleProfile;
  active: boolean;
  createdAt: string;
};

/** Compact style card passed to the Content Agent for Step 7 prompt generation. */
export type VisualStyleCardPromptItem = {
  id: string;
  title: string;
  layoutArchetype: LayoutArchetype;
  ownerNote: string | null;
  styleProfile: VisualStyleProfile;
};

/** Verifies actual image file signature (magic bytes) rather than trusting client Content-Type alone. */
export function detectImageMimeType(bytes: Uint8Array): VisualReferenceMimeType | null {
  if (bytes.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function fallbackStyleProfile(ownerNote: string): {
  layoutArchetype: LayoutArchetype;
  styleProfile: VisualStyleProfile;
} {
  const note = ownerNote.trim();
  return {
    layoutArchetype: "editorial_illustration",
    styleProfile: {
      composition: note
        ? `Owner reference direction: ${note}`
        : "Single focal visual metaphor with generous negative space and clear hierarchy.",
      background: "Clean matte editorial canvas with restrained contrast and soft lighting.",
      typography: "Bold geometric sans-serif headline (<= 7 words) paired with minimal micro-labels.",
      colorPalette: "Neutral off-white/charcoal base with one focused brand accent color.",
      visualElements: [
        "Focal conceptual diagram or editorial illustration",
        "Crisp directional cues with zero cluttered boxes",
      ],
      spacingAndDensity: "Low density, airy margins, mobile-first legibility.",
      bestForPostTypes: ["Frameworks", "System breakdowns", "Contrarian insights"],
      avoidPatterns: [
        "Repetitive heading + text + bulleted pointers + footer box cards",
        "Company logos or watermarks",
      ],
    },
  };
}
