import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} aria-hidden>
      <defs>
        <linearGradient id="tv-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22C55E" />
          <stop offset="1" stopColor="#38BDF8" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="5.5" width="29" height="21" rx="4" fill="none" stroke="url(#tv-g)" strokeWidth="2" />
      <line x1="16" y1="5.5" x2="16" y2="26.5" stroke="url(#tv-g)" strokeWidth="1.5" />
      <circle cx="16" cy="16" r="4" fill="none" stroke="url(#tv-g)" strokeWidth="1.5" />
      <circle cx="9" cy="12" r="1.8" fill="#EF4444" />
      <circle cx="23" cy="20" r="1.8" fill="#3B82F6" />
    </svg>
  );
}

export function Logo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="font-display text-[15px] font-semibold tracking-tight">
        TactiVision <span className="text-primary">AI</span>
      </span>
    </Link>
  );
}
