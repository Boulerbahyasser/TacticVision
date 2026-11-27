"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Loader2, LogIn, UserPlus } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { safeNext, useAuth } from "./auth-provider";

const INPUT = "mt-1.5 w-full rounded-lg border border-line-strong bg-bg/60 px-3 py-2 text-sm outline-none focus:border-primary/60";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { status, setUser } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // already signed in → go straight on
  useEffect(() => {
    if (status === "signed-in") router.replace(next);
  }, [status, next, router]);

  const isRegister = mode === "register";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isRegister && password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = isRegister ? await api.register(email, password, fullName) : await api.login(email, password);
      setUser(res.user);
      router.replace(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  };

  const otherHref = `${isRegister ? "/login" : "/register"}${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <main className="grid min-h-[calc(100dvh-4rem)] place-items-center px-4 py-10">
      <Card className="w-full max-w-sm p-6 sm:p-7">
        <div className="mb-6 text-center">
          <LogoMark className="mx-auto mb-3 size-10" />
          <h1 className="font-display text-2xl font-semibold tracking-tight">{isRegister ? "Create your account" : "Welcome back"}</h1>
          <p className="mt-1 text-sm text-muted">{isRegister ? "Your clips and analyses stay private to you." : "Sign in to see your analyses."}</p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {isRegister && (
            <label className="block text-sm">
              <span className="text-muted">Name</span>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" maxLength={120} className={INPUT} />
            </label>
          )}
          <label className="block text-sm">
            <span className="text-muted">Email</span>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={INPUT} />
          </label>
          <label className="block text-sm">
            <span className="text-muted">Password</span>
            <input
              type="password"
              required
              minLength={isRegister ? 8 : 1}
              maxLength={72}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isRegister ? "new-password" : "current-password"}
              className={INPUT}
            />
            {isRegister && <span className="mt-1 block text-xs text-subtle">At least 8 characters.</span>}
          </label>
          {isRegister && (
            <label className="block text-sm">
              <span className="text-muted">Confirm password</span>
              <input type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" className={INPUT} />
            </label>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {error}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : isRegister ? <UserPlus /> : <LogIn />}
            {isRegister ? "Create account" : "Sign in"}
          </Button>
        </form>

        <p className="mt-5 text-center text-sm text-muted">
          {isRegister ? "Already have an account?" : "New to TactiVision?"}{" "}
          <Link href={otherHref} className="text-primary hover:underline">
            {isRegister ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </Card>
    </main>
  );
}
