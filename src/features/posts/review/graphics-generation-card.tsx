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

export function GraphicsGenerationCard({
  clientId,
  postId,
  brief,
  initialGraphics,
  defaultImageModel,
  canGenerate,
  canRedraft,
}: {
  clientId: string;
  postId: string;
  brief?: GraphicDesignBrief | null;
  initialGraphics: GeneratedGraphicWithUrl[];
  defaultImageModel: string;
  canGenerate: boolean;
  canRedraft: boolean;
}) {
  const router = useRouter();
  const { startTask } = useBackgroundTasks();

  const currentFormat: VisualFormat =
    brief?.visualFormat ??
    (brief?.carouselSlides && brief.carouselSlides.length > 0 ? "carousel" : "single_image");

  const [promptText, setPromptText] = useState(brief?.prompt ?? "");
  const [slidePrompts, setSlidePrompts] = useState<Record<number, string>>(() => {
    const map: Record<number, string> = {};
    for (const s of brief?.carouselSlides ?? []) {
      map[s.slideNumber] = s.prompt;
    }
    return map;
  });
  const [model, setModel] = useState(defaultImageModel);
  const [includeVisualDirection, setIncludeVisualDirection] = useState(false);
  const [graphics, setGraphics] = useState<GeneratedGraphicWithUrl[]>(initialGraphics);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [switchingFormat, setSwitchingFormat] = useState<VisualFormat | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!brief) return null;

  const slides = brief.carouselSlides ?? [];

  async function handleGenerate(options: { prompt: string; slideNumber?: number | null }) {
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
      detail: `Model: ${model.trim() || defaultImageModel}`,
      run: async () => {
        try {
          const response = await fetch(`/api/client/${clientId}/posts/${postId}/graphics`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prompt: cleanPrompt,
              model: model.trim() || defaultImageModel,
              includeVisualDirection,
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
              ? `Slide ${options.slideNumber} generated with ${json.data.graphic.model}`
              : `Generated with ${json.data.graphic.model}`,
          };
        } finally {
          setGeneratingKey(null);
        }
      },
    });
  }

  async function handleSwitchFormat(targetFormat: VisualFormat) {
    if (!canRedraft || switchingFormat || targetFormat === currentFormat) return;
    setSwitchingFormat(targetFormat);
    setError(null);

    const instruction =
      targetFormat === "carousel"
        ? "Switch graphic format to carousel: keep the core post message and generate a detailed 8-10 slide carousel in graphic_design_brief.carouselSlides (one complete, detailed, ready-to-paste image prompt for every single slide sharing one cohesive visual system)."
        : targetFormat === "gif"
          ? "Switch graphic format to gif: keep the post copy aligned and generate a detailed looping animated GIF prompt in graphic_design_brief with visualFormat='gif'."
          : "Switch graphic format to single_image: keep the post copy aligned and generate one high-impact single-image prompt in graphic_design_brief with visualFormat='single_image'.";

    startTask({
      id: `switch-visual-${postId}-${targetFormat}`,
      title: `Switching visual to ${FORMAT_LABELS[targetFormat]}`,
      detail: "Regenerating post & visual prompts…",
      run: async () => {
        try {
          const response = await fetch(`/api/client/${clientId}/posts/${postId}/redraft`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ editNote: instruction }),
          });
          const json = (await response.json().catch(() => null)) as
            | { ok: true }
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

          router.refresh();
          return { detail: `Updated visual format to ${FORMAT_LABELS[targetFormat]}` };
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

      {/* Format recommendation & override bar */}
      <div className="flex flex-col gap-2 rounded-control border border-border-subtle bg-soft-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="success">
              <Sparkles className="mr-1 h-3 w-3" />
              AI suggests: {FORMAT_LABELS[currentFormat]}
            </Badge>
            <Badge variant="outline">{brief.visualType}</Badge>
            <Badge variant="neutral">{brief.dimensions}</Badge>
          </div>
        </div>
        {brief.formatRationale ? (
          <p className="text-caption text-muted-foreground">{brief.formatRationale}</p>
        ) : null}
        {canRedraft ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-caption font-medium text-muted-foreground">Switch format:</span>
            {(["single_image", "carousel", "gif"] as const).map((fmt) => {
              const active = fmt === currentFormat;
              const Icon = fmt === "carousel" ? Layers : fmt === "gif" ? Film : ImageIcon;
              return (
                <button
                  key={fmt}
                  type="button"
                  disabled={active || switchingFormat !== null}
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

      {/* Model selector & Generate button */}
      {canGenerate ? (
        <div className="flex flex-col gap-2.5 rounded-control border border-border-grey bg-soft-white p-3">
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`image-model-${postId}`}
              className="text-caption font-medium text-muted-foreground"
            >
              OpenRouter image model
            </label>
            <input
              id={`image-model-${postId}`}
              type="text"
              list={`image-model-options-${postId}`}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={defaultImageModel}
              className="w-full rounded-control border border-border-grey bg-white px-2.5 py-1.5 font-mono text-caption text-near-black focus:border-link focus:outline-none"
            />
            <datalist id={`image-model-options-${postId}`}>
              <option value="openai/gpt-image-2.6-flare">OpenAI: GPT Image 2.6 Flare</option>
              <option value="openai/gpt-5.4-image-2">OpenAI: GPT-5.4 Image 2</option>
              <option value="google/gemini-nano-banana-3">Google: Nano Banana 3</option>
              <option value="google/gemini-3-pro-image">Google: Nano Banana Pro (Gemini 3 Pro Image)</option>
              <option value="google/gemini-3.1-flash-image">Google: Nano Banana 2 (Gemini 3.1 Flash Image)</option>
              <option value="google/gemini-2.5-flash-image">Google: Nano Banana (Gemini 2.5 Flash Image)</option>
            </datalist>
          </div>
          <label className="flex items-center gap-2 text-caption text-muted-foreground">
            <input
              type="checkbox"
              checked={includeVisualDirection}
              onChange={(e) => setIncludeVisualDirection(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border-grey"
            />
            Also append visual direction breakdown (off = sends prompt only)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="brand"
              size="sm"
              disabled={!promptText.trim() || generatingKey !== null}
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
          <div className="flex items-center justify-between">
            <h4 className="text-caption font-semibold text-near-black">
              Carousel slide prompts ({slides.length} slides)
            </h4>
          </div>
          <div className="flex flex-col gap-2">
            {slides.map((slide) => {
              const value = slidePrompts[slide.slideNumber] ?? slide.prompt;
              const isBusy = generatingKey === `slide-${slide.slideNumber}`;
              return (
                <details
                  key={slide.slideNumber}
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
          <div className="flex items-center justify-between">
            <h4 className="text-caption font-semibold text-near-black">
              Generated graphics ({graphics.length})
            </h4>
          </div>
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
                    <Badge variant="outline">{item.model}</Badge>
                    {item.slideNumber ? (
                      <Badge variant="neutral">Slide {item.slideNumber}</Badge>
                    ) : null}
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
            <dd>{brief.scene}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Background</dt>
            <dd>{brief.background}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Typography</dt>
            <dd>{brief.typography}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Palette</dt>
            <dd>{brief.palette}</dd>
          </div>
          <div>
            <dt className="font-medium text-near-black">Elements</dt>
            <dd>
              <ul className="mt-1 list-disc pl-4">
                {brief.elements.map((el, i) => (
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
