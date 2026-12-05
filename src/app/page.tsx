import { Camera, Hand, BadgeCheck } from "lucide-react";
import { CreateBillForm } from "@/components/create-bill-form";
import { DemoBillButton } from "@/components/demo-bill-button";

const STEPS = [
  { icon: Camera, title: "Snap Resit", desc: "AI baca item terus dari gambar" },
  { icon: Hand, title: "Tanda Lauk", desc: "Setiap orang tap lauk dia sendiri" },
  { icon: BadgeCheck, title: "Settle Duit", desc: "DuitNow QR, jumlah exact sen" },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-4 py-6">
      <header className="flex flex-col gap-1.5 text-center">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Lauk<span className="text-primary">Siapa</span>
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Resit splitter tanpa daftar untuk geng bilik — tanda lauk sendiri, terus dapat DuitNow QR.
        </p>
      </header>

      {/* 3-step hero: judges & first-timers understand the loop before scrolling. */}
      <section aria-label="Cara LaukSiapa berfungsi" className="grid grid-cols-3 gap-2">
        {STEPS.map(({ icon: Icon, title, desc }, i) => (
          <div
            key={title}
            className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed bg-card px-2 py-3 text-center"
          >
            <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Icon className="size-5" aria-hidden="true" />
            </div>
            <p className="text-xs font-bold leading-tight">
              {i + 1}. {title}
            </p>
            <p className="text-[11px] leading-tight text-muted-foreground">{desc}</p>
          </div>
        ))}
      </section>

      <DemoBillButton />

      <CreateBillForm />

      <footer className="mt-auto border-t border-dashed pt-4 pb-2 text-center text-xs text-muted-foreground">
        <p className="font-medium text-foreground/80">LaukSiapa · Tanpa daftar, tanpa drama kutip duit.</p>
        <p className="mt-0.5">Dibina untuk geng bilik dengan ILMU Vision.</p>
      </footer>
    </main>
  );
}
