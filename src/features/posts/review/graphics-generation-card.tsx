"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Sparkles,
  Wand2,
} from "lucide-react";

import { useBackgroundTasks } from "@/components/shared/background-tasks-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type {
  GraphicDesignBrief,
  VisualFormat,
} from "@/lib/ai/playbooks/contracts";
import { CopyPromptButton } from "./copy-prompt-button";
import type { GeneratedGraphicWithUrl } from "./graphic-generation-service";

const FORMAT_LABELS: Record<VisualFormat, string> = {
  single_image: "Single image",
  carousel: "Carousel",
  gif: "Animated GIF",
};

function inferVisualFormat(brief?: GraphicDesignBrief | null): VisualFormat {
  if (!brief) return "single_image";
  if (brief.visualFormat) return brief.visualFormat;
  if (brief.carouselSlides && brief.carouselSlides.length > 0) return "carousel";
  if (/\b(carousel|slides?)\b/i.test(brief.visualType) || /\b\d+\s*slides?\b/i.test(brief.dimensions)) {
    return "carousel";
  }
  if (/\b(gif|animated|animation|loop)\b/i.test(brief.visualType)) {
    return "gif";
  }
  return "single_image";
}

function buildSlidePromptMap(brief?: GraphicDesignBrief | null): Record<number, string> {
  const map: Record<number, string> = {};
  for (const s of brief?.carouselSlides ?? []) {
    map[s.slideNumber] = s.prompt;
  }
  return map;
}

export function GraphicsGenerationCard({
  clientId,
  postId,
  brief,
  initialGraphics,
  canGenerate,
  canRedraft,
}: {
  clientId: string;
  postId: string;
  brief?: GraphicDesignBrief | null;
  initialGraphics: GeneratedGraphicWithUrl[];
  defaultImageModel?: string;
  canGenerate: boolean;
  canRedraft: boolean;
}) {
  const router = useRouter();
  const { startTask } = useBackgroundTasks();

  const [activeBrief, setActiveBrief] = useState<GraphicDesignBrief | null>(brief ?? null);
  const [promptText, setPromptText] = useState(brief?.prompt ?? "");
  const [slidePrompts, setSlidePrompts] = useState<Record<number, string>>(() =>
    buildSlidePromptMap(brief),
  );
  const [graphics, setGraphics] = useState<GeneratedGraphicWithUrl[]>(initialGraphics);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [switchingFormat, setSwitchingFormat] = useState<VisualFormat | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!activeBrief) return null;

  const currentFormat = inferVisualFormat(activeBrief);
  const slides = activeBrief.carouselSlides ?? [];
  const needsSlideBreakdown = currentFormat === "carousel" && slides.length === 0;

  function handleGenerate(options: { prompt: string; slideNumber?: number | null }) {
    const cleanPrompt = options.prompt.trim();
    if (!cleanPrompt || generatingKey) return;

    const key = options.slideNumber ? `slide-${options.slideNumber}` : "main";
    setGeneratingKey(key);
    setError(null);

    startTask({
      id: `generate-graphic-${postId}-${key}`,
      title: options.slideNumber
        ? `Generating Carousel Slide ${options.slideNumber}`
        : "Generating graphic",
      detail: "Creating graphic from prompt…",
      run: async () => {
        try {
          const response = await fetch(`/api/client/${clientId}/posts/${postId}/graphics`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prompt: cleanPrompt,
              includeVisualDirection: false,
              slideNumber: options.slideNumber ?? null,
              visualFormat: currentFormat,
            }),
          });
          const json = (await response.json().catch(() => null)) as
            | { ok: true; data: { graphic: GeneratedGraphicWithUrl } }
            | { ok: false; error?: { message?: string } }
            | null;

          if (!response.ok || !json || !json.ok) {
            const msg =
              json && !json.ok && json.error?.message
                ? json.error.message
                : "Graphic generation failed.";
            setError(msg);
            throw new Error(msg);
          }

          setGraphics((prev) => [json.data.graphic, ...prev]);
          router.refresh();
          return {
            detail: options.slideNumber
              ? `Slide ${options.slideNumber} generated`
              : "Graphic generated",
          };
        } finally {
          setGeneratingKey(null);
        }
      },
    });
  }

  function handleSwitchFormat(targetFormat: VisualFormat) {
    if (!canRedraft || switchingFormat) return;
    if (targetFormat === currentFormat && !(targetFormat === "carousel" && slides.length === 0)) {
      return;
    }

    setSwitchingFormat(targetFormat);
    setError(null);

    startTask({
      id: `switch-visual-${postId}-${targetFormat}`,
      title: `Switching visual to ${FORMAT_LABELS[targetFormat]}`,
      detail:
        targetFormat === "carousel"
          ? "Generating slide-by-slide carousel prompts…"
          : `Generating ${FORMAT_LABELS[targetFormat].toLowerCase()} prompt…`,
      run: async () => {
        try {
          const response = await fetch(`/api/client/${clientId}/posts/${postId}/graphics/brief`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ targetFormat }),
          });
          const json = (await response.json().catch(() => null)) as
            | { ok: true; data: { brief: GraphicDesignBrief } }
            | { ok: false; error?: { message?: string } }
            | null;

          if (!response.ok || !json || !json.ok) {
            const msg =
              json && !json.ok && json.error?.message
                ? json.error.message
                : "Could not switch visual format.";
            setError(msg);
            throw new Error(msg);
          }

          const nextBrief = json.data.brief;
          setActiveBrief(nextBrief);
          setPromptText(nextBrief.prompt);
          setSlidePrompts(buildSlidePromptMap(nextBrief));
          router.refresh();
          return {
            detail:
              targetFormat === "carousel" && nextBrief.carouselSlides?.length
                ? `Generated ${nextBrief.carouselSlides.length} slide prompts`
                : `Switched to ${FORMAT_LABELS[targetFormat]}`,
          };
        } finally {
          setSwitchingFormat(null);
        }
      },
    });
  }

  return (
    <div className="flex flex-col gap-4 rounded-card border border-border-grey bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ImageIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-link" />
          <h3 className="text-small font-semibold text-near-black">Graphics generation</h3>
        </div>
        <CopyPromptButton text={promptText} label="Copy prompt" />
      </div>

      {/* Format recommendation & switcher */}
      <div className="flex flex-col gap-2 rounded-control border border-border-subtle bg-soft-white p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="success">
            <Sparkles className="mr-1 h-3 w-3" />
            AI suggests: {FORMAT_LABELS[currentFormat]}
          </Badge>
          <Badge variant="outline">{activeBrief.visualType}</Badge>
          <Badge variant="neutral">{activeBrief.dimensions}</Badge>
        </div>
        {activeBrief.formatRationale ? (
          <p className="text-caption text-muted-foreground">{activeBrief.formatRationale}</p>
        ) : null}
        {canRedraft ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-caption font-medium text-muted-foreground">Switch format:</span>
            {(["single_image", "carousel", "gif"] as const).map((fmt) => {
              const active = fmt === currentFormat;
              const allowClick = !active || (fmt === "carousel" && needsSlideBreakdown);
              const Icon = fmt === "carousel" ? Layers : fmt === "gif" ? Film : ImageIcon;
              return (
                <button
                  key={fmt}
                  type="button"
                  disabled={!allowClick || switchingFormat !== null}
                  onClick={() => handleSwitchFormat(fmt)}
                  className={`inline-flex items-center gap-1 rounded-pill border px-2.5 py-1 text-caption font-medium transition ${
                    active
                      ? "border-link bg-link/10 text-link"
                      : "border-border-grey bg-white text-near-black hover:border-link/50"
                  } disabled:cursor-default`}
                >
                  {switchingFormat === fmt ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Icon className="h-3 w-3" />
                  )}
                  {FORMAT_LABELS[fmt]}
                </button>
              );
            })}
          </div>
        ) : null}
        {needsSlideBreakdown && canRedraft ? (
          <div className="pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={switchingFormat !== null}
              onClick={() => handleSwitchFormat("carousel")}
            >
              {switchingFormat === "carousel" ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Layers className="mr-1.5 h-3.5 w-3.5" />
              )}
              Generate slide-by-slide prompts
            </Button>
          </div>
        ) : null}
      </div>

      {/* Editable main prompt */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={`graphic-prompt-${postId}`}
          className="text-caption font-medium text-muted-foreground"
        >
          {currentFormat === "carousel"
            ? "Cover slide prompt (editable)"
            : currentFormat === "gif"
              ? "Animated GIF prompt (editable)"
              : "Image prompt (editable)"}
        </label>
        <Textarea
          id={`graphic-prompt-${postId}`}
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
          rows={6}
          className="text-small leading-relaxed"
        />
      </div>

      {/* Generate button */}
      {canGenerate ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="brand"
            size="sm"
            disabled={!promptText.trim() || generatingKey !== null || switchingFormat !== null}
            onClick={() =>
              handleGenerate({
                prompt: promptText,
                slideNumber: currentFormat === "carousel" ? 1 : null,
              })
            }
          >
            {generatingKey === "main" || generatingKey === "slide-1" ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="mr-1.5 h-3.5 w-3.5" />
            )}
            {currentFormat === "carousel" ? "Generate Cover Slide" : "Generate Graphic"}
          </Button>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-caption text-danger-strong">
          {error}
        </p>
      ) : null}

      {/* Carousel slide-by-slide prompts */}
      {slides.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
          <h4 className="text-caption font-semibold text-near-black">
            Carousel slide prompts ({slides.length} slides)
          </h4>
          <div className="flex flex-col gap-2">
            {slides.map((slide) => {
              const value = slidePrompts[slide.slideNumber] ?? slide.prompt;
              const isBusy = generatingKey === `slide-${slide.slideNumber}`;
              return (
                <details
                  key={slide.slideNumber}
                  open={slide.slideNumber === 1}
                  className="rounded-control border border-border-grey bg-soft-white p-3"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-2 text-small font-medium text-near-black">
                    <span>
                      Slide {slide.slideNumber}: {slide.slideTitle}
                    </span>
                  </summary>
                  <div className="mt-2.5 flex flex-col gap-2">
                    <Textarea
                      value={value}
                      onChange={(e) =>
                        setSlidePrompts((prev) => ({
                          ...prev,
                          [slide.slideNumber]: e.target.value,
                        }))
                      }
                      rows={4}
                      className="bg-white text-caption leading-relaxed"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <CopyPromptButton text={value} label="Copy slide prompt" />
                      {canGenerate ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={!value.trim() || generatingKey !== null}
                          onClick={() =>
                            handleGenerate({
                              prompt: value,
                              slideNumber: slide.slideNumber,
                            })
                          }
                        >
                          {isBusy ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Wand2 className="mr-1.5 h-3.5 w-3.5" />
                          )}
                          Generate Slide {slide.slideNumber}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Generated graphics gallery */}
      {graphics.length > 0 ? (
        <div className="flex flex-col gap-3 border-t border-border-subtle pt-3">
          <h4 className="text-caption font-semibold text-near-black">
            Generated graphics ({graphics.length})
          </h4>
          <div className="grid grid-cols-1 gap-3">
            {graphics.map((item) => (
              <div
                key={item.id}
                className="overflow-hidden rounded-control border border-border-grey bg-soft-white"
              >
                {item.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.imageUrl}
                    alt={`Generated graphic (${item.model})`}
                    className="max-h-[420px] w-full bg-white object-contain"
                  />
                ) : (
                  <div className="flex h-32 items-center justify-center text-caption text-muted-foreground">
                    Preview unavailable
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-grey px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.slideNumber ? (
                      <Badge variant="neutral">Slide {item.slideNumber}</Badge>
                    ) : null}
                    <Badge variant="outline">{item.model}</Badge>
                  </div>
                  {item.imageUrl ? (
                    <div className="flex items-center gap-2">
                      <a
                        href={item.imageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-caption font-medium text-link hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Open
                      </a>
                      <a
                        href={item.imageUrl}
                        download={`virel-graphic-${item.slideNumber ? `slide-${item.slideNumber}-` : ""}${item.id.slice(0, 8)}.png`}
                        className="inline-flex items-center gap-1 text-caption font-medium text-near-black hover:underline"
                      >
                        <Download className="h-3 w-3" />
                        Download
                      </a>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Visual direction breakdown */}
      <details className="group border-t border-border-subtle pt-3">
        <summary className="cursor-pointer text-caption font-medium text-secondary-dark">
          Visual direction breakdown
        </summary>
        <dl className="mt-2 flex flex-col gap-2 text-caption text-muted-foreground">
          <div>
            <dt className="font-medium text-near-black">Scene</dt>
            <dd>{activeBrief.scene}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Background</dt>
            <dd>{activeBrief.background}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Typography</dt>
            <dd>{activeBrief.typography}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Palette</dt>
            <dd>{activeBrief.palette}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Elements</dt>
            <dd>
              <ul className="mt-1 list-disc pl-4">
                {activeBrief.elements.map((el, i) => (
                  <li key={i}>{el}</li>
                ))}
              </ul>
            </dd>
          </div>
        </dl>
      </details>
    </div>
  );
}
