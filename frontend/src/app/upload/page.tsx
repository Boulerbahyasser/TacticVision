import { Suspense } from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { UploadFlow } from "./upload-flow";

export const metadata = { title: "New analysis — TactiVision AI" };

export default function UploadPage() {
  return (
    <>
      <SiteHeader />
      <Suspense>
        <RequireAuth>
          <UploadFlow />
        </RequireAuth>
      </Suspense>
    </>
  );
}
