"use client";
import { useEffect, useState } from "react";
import { inputCls } from "@/components/ui";

/**
 * Number box that behaves like a spreadsheet cell: no spinner arrows, no stray
 * leading zeros ("0100"), accepts "$1,250.50", and tidies the value when you leave it.
 * `money` boxes hold cents and show dollars.
 */
export function NumberInput({ value, onChange, money = false, decimals, className = "", ...rest }: {
  value: number; onChange: (v: number) => void; money?: boolean; decimals?: number; className?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type">) {
  const show = (v: number) => {
    const n = money ? v / 100 : v;
    return money ? n.toFixed(2) : decimals != null ? String(Number(n.toFixed(decimals))) : String(n);
  };
  const [text, setText] = useState(() => show(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setText(show(value)); }, [value, editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const parse = (t: string) => {
    const n = Number(t.replace(/[$,\s]/g, ""));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onFocus={(e) => { setEditing(true); e.currentTarget.select(); }}
      onChange={(e) => {
        const t = e.target.value;
        if (!/^[$\d,.\s]*$/.test(t)) return;
        setText(t);
        const n = parse(t);
        onChange(money ? Math.round(n * 100) : n);
      }}
      onBlur={() => { setEditing(false); setText(show(value)); }}
      className={`${inputCls} text-right font-mono ${className}`}
    />
  );
}
