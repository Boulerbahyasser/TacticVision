"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "./auth-provider";

/** Renders its children only for a signed-in user; otherwise redirects to /login?next=<here>. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { status, refresh } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status !== "signed-out") return;
    const here = pathname + (typeof window !== "undefined" ? window.location.search : "");
    router.replace(`/login?next=${encodeURIComponent(here)}`);
  }, [status, pathname, router]);

  if (status === "signed-in") return <>{children}</>;

  if (status === "offline")
    return (
      <div className="grid min-h-[60dvh] place-items-center px-4">
        <div className="max-w-md rounded-2xl border border-line bg-panel p-6 text-center">
          <AlertTriangle className="mx-auto mb-3 size-8 text-warn" />
          <h2 className="mb-1 font-medium">Analysis server unavailable</h2>
          <p className="mb-5 text-sm text-muted">Cannot reach the backend to check your session. Is it running? The demo works without it.</p>
          <div className="flex justify-center gap-2">
            <Button variant="secondary" onClick={() => void refresh()}>
              <RefreshCw /> Retry
            </Button>
            <Button asChild>
              <Link href="/analysis/demo">Open the demo</Link>
            </Button>
          </div>
        </div>
      </div>
    );

  return (
    <div className="grid min-h-[60dvh] place-items-center">
      <Loader2 className="size-5 animate-spin text-primary" aria-label="Checking your session" />
    </div>
  );
}
