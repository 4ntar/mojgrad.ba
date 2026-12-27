import { createContext, useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Wordmark } from "@/components/brand/Logo";
import { Aurora } from "@/components/effects/Aurora";
import { Skeleton } from "@/components/ui/skeleton";

/** Where a loading state stands: the whole window (no shell yet), a shell's content area, or the auth card. */
type Frame = "app" | "page" | "form";
const FrameContext = createContext<Frame>("app");

/** A shell marks its content area, so a loading state inside it fills that area and not the whole window. */
export function SkeletonFrame({ frame, children }: { frame: Exclude<Frame, "app">; children: ReactNode }) {
  return <FrameContext value={frame}>{children}</FrameContext>;
}

/**
 * The loading state of a page that is not there yet (owner's request of 2026-12-22): skeleton blocks in the shape
 * of what comes, with the wordmark where it will stand, never a spinner or the logo. It shows while the app starts
 * (the router's hydrate fallback), while a guard or the first screen waits for the session, and while a lazy
 * shell loads. Pages draw their own skeletons for their data (DESIGN_SYSTEM §6).
 */
export function LoadingSkeleton() {
  const frame = useContext(FrameContext);
  if (frame === "page") return <PageSkeleton />;
  if (frame === "form") return <FormSkeleton />;
  return <AppSkeleton />;
}

const NAV = ["home", "map", "reports", "board", "analytics", "institutions"];
const CARDS = ["a", "b", "c", "d", "e", "f"];

function LoadingText() {
  const { t } = useTranslation();
  return <span className="sr-only">{t("states.loading")}</span>;
}

/** A page heading and a grid of cards, the outline most pages share. */
function PageBlocks() {
  return (
    <div className="mx-auto w-full max-w-[75rem] px-4 py-8 sm:px-6 lg:py-10 xl:px-8" aria-hidden="true">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-3 h-9 w-full max-w-md" />
      <Skeleton className="mt-3 h-4 w-full max-w-xl" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {CARDS.map((key) => (
          <div key={key} className="surface-card overflow-hidden">
            <Skeleton className="aspect-[16/9] rounded-none" />
            <div className="space-y-2.5 p-5">
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div role="status">
      <LoadingText />
      <PageBlocks />
    </div>
  );
}

/** The auth card's form: heading, two fields and the button. */
function FormSkeleton() {
  return (
    <div role="status" className="space-y-4">
      <LoadingText />
      <div className="space-y-4" aria-hidden="true">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="mt-6 h-12 w-full rounded-2xl" />
        <Skeleton className="h-12 w-full rounded-2xl" />
        <Skeleton className="h-12 w-full rounded-full" />
      </div>
    </div>
  );
}

/** The public shell's outline (PublicShell): the sidebar on desktop, the header and the pill nav on phones. */
function AppSkeleton() {
  return (
    <div role="status" className="relative isolate min-h-dvh">
      <Aurora intensity="soft" fixed />
      <LoadingText />
      <div className="flex" aria-hidden="true">
        <div className="sticky top-0 hidden h-dvh w-[272px] shrink-0 p-3 lg:block">
          <div className="glass flex h-full flex-col rounded-[28px] shadow-lg">
            <div className="flex h-[72px] items-center px-5">
              <Wordmark />
            </div>
            <div className="px-3">
              <Skeleton className="h-14 rounded-2xl" />
            </div>
            <div className="mt-4 space-y-2 px-3">
              {NAV.map((key) => (
                <Skeleton key={key} className="h-11 rounded-2xl" />
              ))}
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="glass sticky top-0 z-30 flex h-[var(--app-header-h)] items-center gap-2 border-x-0 border-t-0 border-b-ink-900/[0.06] px-3 lg:hidden">
            <span className="flex h-11 shrink-0 items-center px-1">
              <Wordmark className="text-[1.0625rem]" />
            </span>
            <Skeleton className="h-10 w-28 rounded-full" />
            <Skeleton className="ml-auto size-10 rounded-full" />
          </div>
          <PageBlocks />
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden" aria-hidden="true">
        <div className="glass h-16 w-full max-w-sm rounded-full shadow-nav" />
      </div>
    </div>
  );
}
