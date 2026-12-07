"use client";

import { CreateBillForm } from "@/components/create-bill-form";
import { LangToggle } from "@/components/lang-toggle";
import { useLang } from "@/lib/i18n";

export function HomeView() {
  const { t } = useLang();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-4 py-5">
      <header className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-extrabold tracking-tight">
            Lauk<span className="text-primary">Siapa</span>
          </h1>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
              {t.home.noLogin}
            </span>
            <LangToggle />
          </div>
        </div>
        <p className="text-base font-bold leading-snug">{t.home.headline}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{t.home.subheadline}</p>
      </header>

      <CreateBillForm />

      <footer className="mt-auto border-t pt-4 pb-2 text-center text-xs text-muted-foreground">
        <p className="font-medium text-foreground/80">{t.home.footerLine1}</p>
        <p className="mt-0.5">{t.home.footerLine2}</p>
      </footer>
    </main>
  );
}
