"use client";

import { Search } from "lucide-react";
import { use, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

import type { StandaloneContentBankOption } from "./standalone-brief-schema";

const typeLabel = (option: StandaloneContentBankOption) =>
  option.sourceType === "content_resource" ? "Resource" : option.entryType === "trend_reaction" ? "Trend reaction" : "Experience";

/**
 * Chooses a Content Bank entry without leaving the form, so typed fields stay. Entries that
 * cannot be drafted from stay listed, disabled, with the same reason the Content Bank shows.
 */
export function ContentBankPicker({
  optionsPromise,
  onPick,
}: {
  optionsPromise: Promise<StandaloneContentBankOption[] | null>;
  onPick: (option: StandaloneContentBankOption) => void;
}) {
  const options = use(optionsPromise);
  const [query, setQuery] = useState("");

  if (!options) {
    return <p role="alert" className="text-small text-danger-strong">Content Bank entries could not be loaded. Refresh the page, or paste a note.</p>;
  }
  if (options.length === 0) {
    return <p className="text-small text-muted-foreground">The Content Bank has no entries yet.</p>;
  }

  const needle = query.trim().toLowerCase();
  const matches = options
    .filter((option) => !needle || `${option.title} ${option.categoryLabel} ${typeLabel(option)}`.toLowerCase().includes(needle))
    .sort((a, b) => Number(b.eligible) - Number(a.eligible));
  const usable = options.filter((option) => option.eligible).length;

  return (
    <div className="flex flex-col gap-2">
      <span className="relative">
        <Search aria-hidden="true" className="absolute left-3 top-[11px] h-4 w-4 text-muted-foreground" />
        <Input
          aria-label="Search Content Bank entries"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
          placeholder="Search by title, type or category"
          className="pl-9"
        />
      </span>
      <p role="status" className="text-caption text-muted-foreground">
        {usable} of {options.length} {options.length === 1 ? "entry" : "entries"} can be drafted from now.
      </p>
      {matches.length === 0 ? <p className="text-small text-muted-foreground">No entry matches this search.</p> : (
        <ul className="max-h-80 overflow-y-auto rounded-control border border-border-default">
          {matches.map((option) => (
            <li key={`${option.sourceType}:${option.id}`} className="border-t border-border-subtle first:border-t-0">
              <button
                type="button"
                disabled={!option.eligible}
                onClick={() => onPick(option)}
                className="flex w-full flex-col gap-1 px-3 py-2.5 text-left hover:bg-surface-hover disabled:cursor-not-allowed disabled:hover:bg-transparent"
              >
                <span className="break-words text-small font-medium text-near-black">{option.title}</span>
                <span className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                  {typeLabel(option)} · {option.categoryLabel}
                  <Badge variant="neutral">{option.allowReuse ? "Reusable" : "Single-use"}</Badge>
                </span>
                {!option.eligible ? <span className="text-caption text-muted-foreground">{option.eligibilityMessage}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
