import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { usePlatformMeta } from "@/features/meta/meta";
import { cn } from "@/lib/utils";

/** „Otvori Mailpit": the local inbox where a development server's e-mail really goes (API `/meta` devMailbox). */
export function MailpitLink({ href, className }: { href: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex min-h-11 items-center gap-1.5 rounded-sm font-bold text-info-fg underline underline-offset-4 outline-none hover:no-underline focus-visible:ring-[3px] focus-visible:ring-brand-300",
        className,
      )}
    >
      {t("auth.devMailbox.open")}
      <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
    </a>
  );
}

/** Development server only: the e-mail just sent is in Mailpit on this machine, not in a real inbox. */
export function DevMailboxHint({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { devMailbox } = usePlatformMeta();
  if (!devMailbox) return null;
  return (
    <div className={cn("rounded-2xl bg-info-tint px-4 pt-3 pb-1 text-left text-body-sm text-info-fg", className)}>
      <p className="font-semibold">{t("auth.devMailbox.text")}</p>
      <MailpitLink href={devMailbox} />
    </div>
  );
}
