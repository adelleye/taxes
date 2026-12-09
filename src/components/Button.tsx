import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  primary?: boolean;
  icon?: ReactNode;
}

export function Button({ primary = false, icon, className, children, ...props }: ButtonProps) {
  return (
    <button type="button" className={clsx("btn", primary ? "btn-primary" : "btn-ghost", className)} {...props}>
      {icon}
      {children}
    </button>
  );
}
