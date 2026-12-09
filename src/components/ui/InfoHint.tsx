"use client";

import { Popover } from "@base-ui-components/react/popover";
import clsx from "clsx";
import { Info } from "lucide-react";
import type { ReactNode } from "react";

/** An ⓘ that explains jargon in a popover: hover on desktop, tap or focus elsewhere. */
export function InfoHint({ label, title, children, className, side = "top" }: { label: string; title?: string; children: ReactNode; className?: string; side?: "top" | "bottom" }) {
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={label} className={clsx("info-hint", className)} openOnHover delay={120}>
        <Info size={14} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="info-positioner" side={side} align="center" sideOffset={8}>
          <Popover.Popup className="info-popup">
            {title ? <Popover.Title className="info-title">{title}</Popover.Title> : null}
            <div className="info-body">{children}</div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
