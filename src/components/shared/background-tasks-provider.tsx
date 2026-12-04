"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  X,
} from "lucide-react";

export type BackgroundTaskStatus = "running" | "success" | "error";

export type BackgroundTaskItem = {
  id: string;
  title: string;
  detail: string;
  status: BackgroundTaskStatus;
  /** 0..100 when explicit progress is supplied; null uses smooth time-based estimate */
  progress: number | null;
  startedAt: number;
  finishedAt?: number;
  href?: string;
  hrefLabel?: string;
  error?: string;
};

export type BackgroundTaskHelpers = {
  update: (patch: {
    title?: string;
    detail?: string;
    progress?: number | null;
    href?: string;
    hrefLabel?: string;
  }) => void;
};

export type StartBackgroundTaskInput = {
  id?: string;
  title: string;
  detail?: string;
  href?: string;
  hrefLabel?: string;
  run: (
    helpers: BackgroundTaskHelpers,
  ) => Promise<{
    detail?: string;
    href?: string;
    hrefLabel?: string;
  } | void>;
};

type BackgroundTasksContextValue = {
  tasks: BackgroundTaskItem[];
  startTask: (input: StartBackgroundTaskInput) => string;
  dismissTask: (id: string) => void;
  clearFinished: () => void;
};

const BackgroundTasksContext = createContext<BackgroundTasksContextValue | null>(
  null,
);

export function useBackgroundTasks(): BackgroundTasksContextValue {
  const ctx = useContext(BackgroundTasksContext);
  if (!ctx) {
    // Graceful no-op fallback for isolated unit tests or screens outside ClientLayout
    return {
      tasks: [],
      startTask: (input) => {
        const id = input.id ?? `local-${Date.now()}`;
        void input.run({ update: () => {} });
        return id;
      },
      dismissTask: () => {},
      clearFinished: () => {},
    };
  }
  return ctx;
}

function formatElapsedSeconds(startedAt: number, now: number): string {
  const secs = Math.max(0, Math.floor((now - startedAt) / 1000));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}:${rem.toString().padStart(2, "0")}`;
}

function estimatedProgress(startedAt: number, now: number): number {
  const secs = Math.max(0, (now - startedAt) / 1000);
  // Smooth asymptotic curve: 12% -> ~88% over ~45s so users see steady life without hitting 100% prematurely
  return Math.min(88, Math.round(12 + 76 * (1 - Math.exp(-secs / 22))));
}

export function BackgroundTasksProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [tasks, setTasks] = useState<BackgroundTaskItem[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hasRunning = tasks.some((t) => t.status === "running");

  useEffect(() => {
    if (!hasRunning) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasRunning]);

  const dismissTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearFinished = useCallback(() => {
    setTasks((prev) => prev.filter((t) => t.status === "running"));
  }, []);

  const startTask = useCallback(
    (input: StartBackgroundTaskInput): string => {
      const id =
        input.id ??
        (typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

      const startedAt = Date.now();
      setNow(startedAt);
      setCollapsed(false);
      setTasks((prev) => [
        {
          id,
          title: input.title,
          detail: input.detail ?? "Working in the background…",
          status: "running",
          progress: null,
          startedAt,
          href: input.href,
          hrefLabel: input.hrefLabel,
        },
        ...prev.filter((t) => t.id !== id).slice(0, 7),
      ]);

      const helpers: BackgroundTaskHelpers = {
        update: (patch) => {
          if (!mountedRef.current) return;
          setTasks((prev) =>
            prev.map((t) =>
              t.id === id
                ? {
                    ...t,
                    ...(patch.title !== undefined ? { title: patch.title } : {}),
                    ...(patch.detail !== undefined ? { detail: patch.detail } : {}),
                    ...(patch.progress !== undefined
                      ? { progress: patch.progress }
                      : {}),
                    ...(patch.href !== undefined ? { href: patch.href } : {}),
                    ...(patch.hrefLabel !== undefined
                      ? { hrefLabel: patch.hrefLabel }
                      : {}),
                  }
                : t,
            ),
          );
        },
      };

      void (async () => {
        try {
          const outcome = await input.run(helpers);
          if (!mountedRef.current) return;
          setTasks((prev) =>
            prev.map((t) =>
              t.id === id
                ? {
                    ...t,
                    status: "success",
                    progress: 100,
                    finishedAt: Date.now(),
                    detail: outcome?.detail ?? "Completed.",
                    href: outcome?.href ?? t.href,
                    hrefLabel: outcome?.hrefLabel ?? t.hrefLabel,
                  }
                : t,
            ),
          );
          router.refresh();
        } catch (err) {
          if (!mountedRef.current) return;
          const message =
            err instanceof Error && err.message
              ? err.message
              : "Something went wrong. Please try again.";
          setTasks((prev) =>
            prev.map((t) =>
              t.id === id
                ? {
                    ...t,
                    status: "error",
                    finishedAt: Date.now(),
                    error: message,
                    detail: message,
                  }
                : t,
            ),
          );
        }
      })();

      return id;
    },
    [router],
  );

  const runningCount = tasks.filter((t) => t.status === "running").length;

  return (
    <BackgroundTasksContext.Provider
      value={{ tasks, startTask, dismissTask, clearFinished }}
    >
      {children}

      {tasks.length > 0 ? (
        <aside
          aria-label="Background activity"
          className="fixed right-4 bottom-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-card border border-border-grey bg-white shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {runningCount > 0 ? (
                <Loader2
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 animate-spin text-brand-purple"
                />
              ) : (
                <CheckCircle2
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-success-strong"
                />
              )}
              <span className="truncate text-small font-semibold text-near-black">
                {runningCount > 0
                  ? `${runningCount} ${runningCount === 1 ? "task" : "tasks"} running`
                  : "Background activity"}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {runningCount === 0 && tasks.length > 0 ? (
                <button
                  type="button"
                  onClick={clearFinished}
                  className="rounded px-1.5 py-0.5 text-caption text-muted-foreground hover:bg-soft-white hover:text-near-black"
                >
                  Clear
                </button>
              ) : null}
              <button
                type="button"
                aria-label={collapsed ? "Expand activity" : "Collapse activity"}
                onClick={() => setCollapsed((c) => !c)}
                className="rounded p-1 text-muted-foreground hover:bg-soft-white hover:text-near-black"
              >
                {collapsed ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {!collapsed ? (
            <ul className="flex max-h-72 flex-col divide-y divide-border-subtle overflow-y-auto">
              {tasks.map((task) => {
                const pct =
                  task.status === "success"
                    ? 100
                    : task.status === "error"
                      ? 100
                      : task.progress !== null
                        ? Math.max(5, Math.min(99, Math.round(task.progress)))
                        : estimatedProgress(task.startedAt, now);

                return (
                  <li key={task.id} className="flex flex-col gap-1.5 px-3.5 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        {task.status === "running" ? (
                          <Loader2
                            aria-hidden="true"
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-brand-purple"
                          />
                        ) : task.status === "success" ? (
                          <CheckCircle2
                            aria-hidden="true"
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-strong"
                          />
                        ) : (
                          <AlertCircle
                            aria-hidden="true"
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-strong"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-small font-medium text-near-black">
                            {task.title}
                          </p>
                          <p
                            className={
                              task.status === "error"
                                ? "text-caption text-danger-strong"
                                : "text-caption text-muted-foreground"
                            }
                          >
                            {task.detail}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {task.status === "running" ? (
                          <span className="font-mono text-caption text-muted-foreground">
                            {formatElapsedSeconds(task.startedAt, now)}
                          </span>
                        ) : (
                          <button
                            type="button"
                            aria-label="Dismiss"
                            onClick={() => dismissTask(task.id)}
                            className="rounded p-0.5 text-muted-foreground hover:bg-soft-white hover:text-near-black"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken">
                      <div
                        className={
                          "h-full rounded-full transition-all duration-500 " +
                          (task.status === "error"
                            ? "bg-danger-strong"
                            : task.status === "success"
                              ? "bg-success-strong"
                              : "bg-brand-purple")
                        }
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    {task.status === "success" && task.href ? (
                      <Link
                        href={task.href}
                        className="inline-flex items-center gap-1 self-start text-caption font-medium text-link underline"
                      >
                        {task.hrefLabel ?? "View"}
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </aside>
      ) : null}
    </BackgroundTasksContext.Provider>
  );
}
