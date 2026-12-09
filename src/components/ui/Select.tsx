"use client";

import { Select as BaseSelect } from "@base-ui-components/react/select";
import clsx from "clsx";
import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export interface Option<T extends string> {
  value: T;
  label: string;
  /** One plain-language line under the label, for users without a finance background. */
  description?: string;
}

interface SelectProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly Option<T>[];
  label: string;
  className?: string;
  /** Rendered at the start of the trigger, e.g. a category dot. */
  start?: ReactNode;
}

/** Styled single-value picker; scales in from its trigger. Non-modal: no scroll lock or layout shift. */
export function Select<T extends string>({ value, onChange, options, label, className, start }: SelectProps<T>) {
  return (
    <BaseSelect.Root<T>
      items={options}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      modal={false}
    >
      <BaseSelect.Trigger aria-label={label} className={clsx("select-trigger", className)}>
        {start}
        <BaseSelect.Value className="select-value" />
        <BaseSelect.Icon className="select-chevron">
          <ChevronDown size={16} aria-hidden="true" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner className="select-positioner" side="bottom" align="start" sideOffset={6} alignItemWithTrigger={false}>
          <BaseSelect.Popup className="select-popup">
            <BaseSelect.List className="select-list">
              {options.map((option) => (
                <BaseSelect.Item key={option.value} value={option.value} className="select-item">
                  <span className="select-item-check" aria-hidden="true">
                    <BaseSelect.ItemIndicator>
                      <Check size={14} />
                    </BaseSelect.ItemIndicator>
                  </span>
                  <BaseSelect.ItemText className="select-item-text">
                    {option.label}
                    {option.description ? <span className="select-item-desc">{option.description}</span> : null}
                  </BaseSelect.ItemText>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

/** Options for every value of a string union, labelled from a lookup table. */
export const optionsOf = <T extends string>(values: readonly T[], labels: Record<T, string>, hints?: Record<T, string>): Option<T>[] =>
  values.map((value) => ({ value, label: labels[value], ...(hints ? { description: hints[value] } : {}) }));
