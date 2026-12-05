"use client";

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="mb-4 text-base font-bold text-slate-800">{title}</h3>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline justify-between text-sm font-medium text-slate-600">
        {label}
        {hint && <span className="text-xs font-normal text-slate-400" dir="ltr">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

export function Chips<T extends string>({ value, options, onChange }: {
  value: T; options: { value: T; label: string; sub?: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value} type="button" onClick={() => onChange(o.value)}
          className={`rounded-xl border-2 px-3 py-2 text-sm transition ${
            value === o.value ? "border-violet-600 bg-violet-50 font-bold text-violet-700" : "border-slate-200 text-slate-600 hover:border-slate-300"
          }`}
        >
          {o.label}
          {o.sub && <span className="block text-[11px] font-normal text-slate-400" dir="ltr">{o.sub}</span>}
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min, max, onChange, unit = "px" }: {
  label: string; value: number; min: number; max: number; onChange: (v: number) => void; unit?: string;
}) {
  return (
    <Field label={label} hint={`${value}${unit}`}>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full" />
    </Field>
  );
}

export function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-1.5">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-9 w-12 cursor-pointer rounded-lg border-0 bg-transparent" />
        <input
          value={value} dir="ltr"
          onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && onChange(e.target.value.toUpperCase())}
          className="w-full bg-transparent font-mono text-sm text-slate-700 outline-none"
        />
      </div>
    </Field>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-4 py-3">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <span className={`relative h-6 w-11 rounded-full transition ${checked ? "bg-violet-600" : "bg-slate-300"}`}>
        <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${checked ? "left-0.5" : "left-[22px]"}`} />
      </span>
    </button>
  );
}

export const input = "w-full rounded-xl border border-slate-200 px-3 py-2.5 text-slate-800 outline-none focus:border-violet-500";

