import { Suspense } from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { AuthForm } from "@/components/auth/auth-form";

export const metadata = { title: "Sign in — TactiVision AI" };

export default function LoginPage() {
  return (
    <>
      <SiteHeader />
      <Suspense>
        <AuthForm mode="login" />
      </Suspense>
    </>
  );
}
