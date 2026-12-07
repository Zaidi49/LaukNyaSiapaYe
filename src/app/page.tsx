import { CreateBillForm } from "@/components/create-bill-form";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-4 py-5">
      <header className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-extrabold tracking-tight">
            Lauk<span className="text-primary">Siapa</span>
          </h1>
          <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
            Tanpa Login
          </span>
        </div>
        <p className="text-base font-bold leading-snug">Split resit kedai makan tanpa drama.</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Upload gambar resit, kawan tap lauk sendiri, terus settle DuitNow.
        </p>
      </header>

      <CreateBillForm />

      <footer className="mt-auto border-t pt-4 pb-2 text-center text-xs text-muted-foreground">
        <p className="font-medium text-foreground/80">LaukSiapa · Tanpa daftar, tanpa drama kutip duit.</p>
        <p className="mt-0.5">Dibina untuk geng bilik dengan ILMU Vision.</p>
      </footer>
    </main>
  );
}
