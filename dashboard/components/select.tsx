"use client";
// The one dropdown for the whole app (decided 2026-12-13). Built on Radix Select, so keyboard use
// (arrows, Home/End, type to jump, Enter, Esc), listbox roles, labels and focus return come from a
// tested library, not from us. The list is drawn by the app, so it matches light and dark; rows are
// 44px or taller, with an optional icon and hint; on a phone it rises from the bottom as a sheet, which a swipe down
// closes and whose dimmed backdrop closes it without the same tap reaching the field under it (sheetTouch.ts).
// check:dropdowns refuses a native <select> anywhere else in the app.
import { useState } from "react";
import * as R from "@radix-ui/react-select";
import { Icon } from "@/dashboard/components/Icon";
import { closeOnPressOutside, useSwipeDown } from "@/dashboard/components/sheetTouch";

export type SelectOption = {
  value: string;
  label: string;
  hint?: string;
  icon?: string;
  /** Icon tint: a colour family from the app's tokens. */
  tone?: "blue" | "acc" | "mint" | "yel" | "red" | "plain";
  disabled?: boolean;
};

// Radix keeps "" for "nothing picked" (the placeholder shows), so an option whose value is "" travels
// under this stand-in.
const EMPTY = "\u0000none";
const out = (v: string) => (v === EMPTY ? "" : v);
// where the list is a sheet from the bottom (globals.css, .sel-pop)
const PHONE = "(max-width: 640px)";

type Props = {
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** The field's name for screen readers when no visible <label htmlFor> points at it. */
  label?: string;
  id?: string;
  name?: string;
  disabled?: boolean;
  placeholder?: string;
  /** "sm" for a field that sits in a dense row; rows in the list stay 44px or taller either way. */
  size?: "sm" | "md";
  /** Sheet title on a phone; defaults to the label. */
  title?: string;
  className?: string;
  style?: React.CSSProperties;
};

export function Select({ options, value, defaultValue, onChange, label, id, name, disabled, placeholder, size = "md", title, className, style }: Props) {
  const [inner, setInner] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const swipe = useSwipeDown<HTMLDivElement>({ onClose: () => setOpen(false), media: PHONE });
  const current = value ?? inner;
  const picked = options.find((o) => o.value === current);
  const rich = options.some((o) => o.icon || o.hint);
  const hasEmpty = options.some((o) => o.value === "");
  const inn = (v: string) => (v === "" && hasEmpty ? EMPTY : v);
  return (
    <R.Root
      value={value === undefined ? undefined : inn(value)}
      defaultValue={defaultValue === undefined ? undefined : inn(defaultValue)}
      onValueChange={(v) => { setInner(out(v)); onChange?.(out(v)); }}
      disabled={disabled}
      open={open}
      onOpenChange={setOpen}
    >
      {name && <input type="hidden" name={name} value={current ?? ""} />}
      <R.Trigger id={id} aria-label={label} className={`sel sel-${size}${className ? ` ${className}` : ""}`} style={style}>
        {picked?.icon && <span className={`sel-ic t-${picked.tone ?? "plain"}`}><Icon name={picked.icon} size={size === "sm" ? 14 : 16} /></span>}
        <span className="sel-v"><R.Value placeholder={placeholder}>{picked?.label}</R.Value></span>
        <R.Icon className="sel-chev">{disabled ? <Icon name="lock" size={15} /> : <Icon name="chevron-down" size={18} />}</R.Icon>
      </R.Trigger>
      <R.Portal>
        <R.Content ref={swipe} onPointerDownOutside={closeOnPressOutside} className={`sel-pop${rich ? " rich" : ""}`} position="popper" sideOffset={6} collisionPadding={12}>
          <div className="sel-head" aria-hidden><span className="sel-grip" /><span className="sel-title">{title ?? label}</span></div>
          <R.ScrollUpButton className="sel-scroll"><Icon name="chevron-up" size={16} /></R.ScrollUpButton>
          <R.Viewport className="sel-list">
            {options.map((o) => (
              <R.Item key={o.value} value={inn(o.value)} disabled={o.disabled} className="sel-row" textValue={o.label}>
                {o.icon && <span className={`sel-ic t-${o.tone ?? "plain"}`}><Icon name={o.icon} size={18} /></span>}
                <span className="sel-txt">
                  <R.ItemText>{o.label}</R.ItemText>
                  {o.hint && <span className="sel-hint">{o.hint}</span>}
                </span>
                <R.ItemIndicator className="sel-tick"><Icon name="check" size={18} /></R.ItemIndicator>
              </R.Item>
            ))}
          </R.Viewport>
          <R.ScrollDownButton className="sel-scroll"><Icon name="chevron-down" size={16} /></R.ScrollDownButton>
        </R.Content>
      </R.Portal>
    </R.Root>
  );
}
