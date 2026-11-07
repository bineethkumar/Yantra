import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

/** Small building blocks of the Instrument design, shared by every screen. */

export function PageHeader({ eyebrow, title, actions }: { eyebrow: string; title: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-2.5">
        <span className="caps text-muted">{eyebrow}</span>
        <h1 className="text-[30px] font-normal leading-tight tracking-tight">{title}</h1>
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ title, aside, children, className = "", flush = false }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`rounded-ui border border-line bg-white ${className}`}>
      {title ? (
        <div className="flex items-center justify-between gap-2 border-b border-line-2 px-5 py-4">
          <h2 className="text-[11px] font-semibold tracking-[0.24em] uppercase">{title}</h2>
          {aside}
        </div>
      ) : null}
      {/* Content gets comfortable padding; `flush` is for lists that pad their own rows. */}
      <div className={flush ? "" : "card-body px-6 pb-6 pt-5"}>{children}</div>
    </section>
  );
}

type BtnProps = ComponentProps<"button"> & { variant?: "primary" | "secondary" | "accent" | "ghost" };
export function Button({ variant = "secondary", className = "", children, ...rest }: BtnProps) {
  const styles = {
    primary: "bg-ink text-white border-transparent hover:bg-black",
    accent: "bg-accent text-white border-transparent",
    secondary: "bg-white text-ink border-[#c8ced6] hover:bg-paper",
    ghost: "bg-transparent text-ink border-transparent hover:bg-paper",
  }[variant];
  return (
    <button
      {...rest}
      className={`inline-flex min-h-[42px] items-center gap-2.5 rounded-ui border px-4 text-[11px] font-medium tracking-[0.18em] uppercase disabled:opacity-50 ${styles} ${className}`}
    >
      {variant === "primary" ? <span className="diamond h-1.5 w-1.5 bg-accent-light" /> : null}
      {children}
    </button>
  );
}

export function ButtonLink({ href, variant = "secondary", children }: { href: string; variant?: "primary" | "secondary"; children: ReactNode }) {
  const styles = variant === "primary" ? "bg-ink text-white border-transparent" : "bg-white text-ink border-[#c8ced6]";
  return (
    <Link href={href} className={`inline-flex min-h-[42px] items-center gap-2.5 rounded-ui border px-4 text-[11px] font-medium tracking-[0.18em] uppercase ${styles}`}>
      {variant === "primary" ? <span className="diamond h-1.5 w-1.5 bg-accent-light" /> : null}
      {children}
    </Link>
  );
}

const TONES = { good: "#1e7a46", warn: "#9a5b00", bad: "#b42318", info: "#2b4c7e", muted: "#5b6470" } as const;
export type Tone = keyof typeof TONES;
export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs font-medium" style={{ color: TONES[tone] }}>
      <span className="diamond" style={{ background: TONES[tone] }} />
      {children}
    </span>
  );
}

export function Kpis({ items }: { items: { label: string; value: string; note?: string; tone?: Tone }[] }) {
  return (
    <section className="relative rounded-ui border border-line bg-white p-1.5">
      <span className="absolute -left-px -top-px h-3.5 w-3.5 border-l-2 border-t-2 border-ink" />
      <span className="absolute -right-px -top-px h-3.5 w-3.5 border-r-2 border-t-2 border-ink" />
      <span className="absolute -bottom-px -left-px h-3.5 w-3.5 border-b-2 border-l-2 border-ink" />
      <span className="absolute -bottom-px -right-px h-3.5 w-3.5 border-b-2 border-r-2 border-ink" />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
        {items.map((k, i) => (
          <div key={k.label} className={`flex flex-col gap-2.5 px-5 py-5 ${i ? "border-l border-line-2" : ""}`}>
            <span className="caps-sm text-muted">{k.label}</span>
            <span className="text-[36px] font-light leading-none tracking-tight tabular-nums">{k.value}</span>
            {k.note ? (
              <span className="flex items-center gap-2 text-xs" style={{ color: TONES[k.tone ?? "muted"] }}>
                <span className="diamond h-1.5 w-1.5" style={{ background: TONES[k.tone ?? "muted"] }} />
                {k.note}
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

export function Field({ label, children, error }: { label: string; children: ReactNode; error?: string[] | undefined }) {
  return (
    <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">
      {label}
      {children}
      {error?.length ? <span className="text-xs font-normal text-bad">{error[0]}</span> : null}
    </label>
  );
}

export const inputCls = "min-h-[42px] rounded-ui border border-[#c8ced6] bg-white px-3.5 text-sm font-normal text-ink transition-colors focus:border-ink focus:outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)]";

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 px-5 py-10">
      <span className="text-sm font-medium">{title}</span>
      {children ? <span className="text-sm text-muted">{children}</span> : null}
    </div>
  );
}

export function Th({ children, right = false }: { children?: ReactNode; right?: boolean }) {
  return <th className={`caps-sm px-3 py-2.5 font-medium text-muted first:pl-5 last:pr-5 ${right ? "text-right" : "text-left"}`}>{children}</th>;
}
export function Td({ children, right = false, mono = false, className = "" }: { children?: ReactNode; right?: boolean; mono?: boolean; className?: string }) {
  return <td className={`px-3 py-3 first:pl-5 last:pr-5 ${right ? "text-right" : ""} ${mono ? "font-mono text-[13px]" : ""} ${className}`}>{children}</td>;
}
