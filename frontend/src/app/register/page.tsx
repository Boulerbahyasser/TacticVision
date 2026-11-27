import { Suspense } from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { AuthForm } from "@/components/auth/auth-form";

export const metadata = { title: "Create account — TactiVision AI" };

export default function RegisterPage() {
  return (
    <>
      <SiteHeader />
      <Suspense>
        <AuthForm mode="register" />
      </Suspense>
    </>
  );
}
