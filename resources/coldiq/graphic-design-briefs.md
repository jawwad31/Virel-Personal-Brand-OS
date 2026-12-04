# ColdIQ Graphic Design Briefs — Ready-to-Paste Image Generation Prompts

Whenever a post benefits from a visual companion (`carousel`, `image`, or an illustrated visual paired with a feed post), produce a **complete, copy-paste-ready Image Generation Prompt** that a user can paste directly into an AI image generator (Grok Imagine, OpenAI Image, Midjourney, Gemini Imagen) or hand straight to a designer.

---

## Anti-Template & Visual Reference Priority Rules (MANDATORY)

1. **NEVER** output the generic repetitive LinkedIn text-card layout (*"Big heading at top → paragraph text → 3–4 boxed bullet pointers → footer bar"*).
2. **NEVER** stamp `"HYPOTHETICAL"`, `"ILLUSTRATIVE"`, or epistemic disclaimers onto the graphic canvas.
3. **VISUAL REFERENCE LIBRARY TAKES VISUAL STYLE LEAD:**
   - When the workspace provides **Visual Reference Library** style cards, **faithfully match the chosen card's visual richness, rendering style, dimensionality, lighting, atmospheric gradients, frosted-glass callout pills, and bold two-tone headline treatment** — while applying the workspace's brand color palette and typography.
   - **NEVER downgrade or flatten** a rich 3D / atmospheric-gradient / glassmorphism / stepped-column reference into a bare white minimalist wireframe or thin-line diagram!
   - Only use a minimalist flat-white style if the workspace's active Visual References or Visual Design System explicitly ask for flat minimalism.

---

## Visual Format Selection (`single_image` vs `carousel` vs `gif`)

Judge the best visual format for every post and set `visualFormat` + `formatRationale`:
- **`single_image` (Default):** Best for sharp contrarian insights, single comparisons, conceptual metaphors, or data stories that land in one glance.
- **`carousel` (Multi-Slide, 6–10 slides):** Propose when the post teaches a multi-step playbook, structured framework, teardown, or checklist where each step deserves its own swipeable slide.
  - When `visualFormat` is `"carousel"`, you **MUST** populate `carouselSlides` with **one complete, detailed, self-contained image generation prompt per slide** (Slide 1 Cover → Slides 2..N-1 Core Points → Final CTA Slide). Every slide prompt must share the exact same visual system, background atmosphere, typography, and brand hex codes so the deck looks unified, while specifying that slide's exact headline, visual focal element, and callouts. Put the Slide 1 Cover prompt in `prompt` as well.
- **`gif` (Short Looping Animation — Use Sparingly):** Propose selectively (only ~15–20% of posts, never back-to-back) when motion genuinely explains the insight better than a static image — such as a before→after transition, a compounding loop, a live funnel flow, or a ranking flip. Write a self-contained looping animation/GIF prompt specifying start state, motion transition, end state, and smooth loop.

---

## High-Impact Visual Archetypes to Match Reference Quality

Choose the visual concept that best matches the post's core idea and the active Visual Reference cards:
1. **3D Hero Object + Frosted-Glass Callout Pills:** A glossy, dimensional 3D focal object (e.g., target & dart, precision prism, glowing funnel, interlocking gears) lit on a luminous soft-gradient studio stage, surrounded by clean frosted-glass floating callout pills with thin leader lines and a bold two-tone top headline.
2. **Atmospheric Gradient Data Curve / Lifecycle Scene:** A luminous glowing curve or trajectory over a rich atmospheric gradient backdrop, with floating frosted-glass stage cards along the curve, subtle motion cues (arrows/paper planes/nodes), and a sleek bottom icon bar.
3. **Dimensional Stepped Columns / Growth Architecture:** Layered, soft-shadowed gradient columns rising left-to-right with 3D folded ribbon headers, crisp grouped icon/node tiers, and clear visual progression.
4. **Split-Screen Contrast (Before vs. After):** Dimensional side-by-side comparison using lighting temperature, depth, and color contrast rather than dry text boxes.
5. **Bold Data / Single-Stat Visual Poster:** High-impact editorial typography paired with dimensional data bars or visual anchors.
6. **Multi-Slide Carousel Concept (8–12 slides, 1080 × 1350px):** Cohesive visual system + Cover Slide ready-to-paste prompt + slide-by-slide visual beats.

---

## Dimensions Reference
- **Portrait Single Visual / Infographic (max mobile feed real estate):** `1080 × 1350px` (4:5) or `1050 × 1380px`
- **Carousel Slide:** `1080 × 1350px` (4:5) per slide, 8–12 slides
- **Square Visual:** `1080 × 1080px` (1:1)

---

## Required Ready-to-Paste Prompt Structure

Every `graphicDesignBrief.prompt` MUST read like a **self-contained, production-ready image generation prompt** specifying all six details clearly:

1. **Scene & Hero Visual:** Exact dimensional subject, focal visual metaphor, camera angle/framing, material finish (e.g., glossy 3D render, frosted glass, luminous glow, soft ambient shadows — matching the chosen Visual Reference card).
2. **Background & Atmosphere:** Exact gradient/surface, depth, studio or atmospheric lighting, and contrast (matching the reference card's mood + workspace brand palette).
3. **Visual Elements & Callouts:** Exact foreground/midground objects, floating glass pills or structured tiers, leader lines, icon badges, and focal hierarchy.
4. **Typography & Headline Treatment:** Bold display headline (≤ 8 words, two-tone brand accent emphasis when matching reference style), crisp short callout labels only — zero walls of text, zero `"HYPOTHETICAL"`/`"ILLUSTRATIVE"` stamps.
5. **Color Palette & Render Finish:** Workspace brand hex codes integrated into rich gradients, specular highlights, and crisp edges.
6. **Aspect Ratio & Exclusions:** Exact dimensions/aspect ratio (e.g., `1080×1350px` 4:5 or `1080×1080px` 1:1), plus negative constraints: *no walls of text, no generic bulleted paragraph cards, no watermarks, no company logos, no distorted text, no "HYPOTHETICAL" badges*.
