"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LayoutDashboard, LogIn, LogOut, PlayCircle, ShieldCheck, Upload } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/controls";
import { useAuth } from "@/components/auth/auth-provider";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/analysis/demo", label: "Demo", icon: PlayCircle },
];

export function SiteHeader() {
  const path = usePathname();
  const { status } = useAuth();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/75 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-1">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "hidden items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:bg-white/5 hover:text-fg sm:flex",
                path?.startsWith(href) && "bg-white/5 text-fg",
              )}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}
          {status === "signed-in" ? (
            <>
              <Button asChild size="sm" className="ml-2">
                <Link href="/upload">
                  <Upload /> Upload video
                </Link>
              </Button>
              <UserMenu />
            </>
          ) : (
            status !== "loading" &&
            path !== "/login" && (
              <Button asChild size="sm" variant="secondary" className="ml-2">
                <Link href="/login">
                  <LogIn /> Sign in
                </Link>
              </Button>
            )
          )}
        </nav>
      </div>
    </header>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const router = useRouter();
  if (!user) return null;
  const name = user.full_name || user.email;
  const initials =
    name
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]!.toUpperCase())
      .join("") || "?";

  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="ml-2 grid size-8 cursor-pointer place-items-center rounded-full border border-line-strong bg-elevated text-xs font-semibold text-fg outline-none transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          {initials}
        </button>
      </DropdownTrigger>
      <DropdownContent>
        <DropdownLabel className="normal-case tracking-normal">
          <div className="truncate text-sm font-medium text-fg">{user.full_name || "Signed in"}</div>
          <div className="truncate text-xs text-muted">{user.email}</div>
        </DropdownLabel>
        {user.role === "admin" && (
          <DropdownLabel className="flex items-center gap-1.5 text-primary">
            <ShieldCheck className="size-3" /> Administrator
          </DropdownLabel>
        )}
        <DropdownSeparator />
        <DropdownItem onSelect={() => router.push("/dashboard")}>
          <LayoutDashboard /> Dashboard
        </DropdownItem>
        <DropdownItem
          onSelect={async () => {
            await logout();
            router.replace("/login");
          }}
        >
          <LogOut /> Sign out
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  );
}
