import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { RequireAuth } from "@/components/auth/require-auth";
import { AnalysisClient } from "./analysis-client";

export const metadata = { title: "Tactical workspace — TactiVision AI" };

async function Resolve({ params }: { params: PageProps<"/analysis/[id]">["params"] }) {
  const { id } = await params;
  // the simulated demo is public; real analyses belong to a signed-in user
  if (id === "demo") return <AnalysisClient id={id} />;
  return (
    <RequireAuth>
      <AnalysisClient id={id} />
    </RequireAuth>
  );
}

export default function AnalysisPage({ params }: PageProps<"/analysis/[id]">) {
  return (
    <Suspense
      fallback={
        <div className="grid h-dvh place-items-center">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      }
    >
      <Resolve params={params} />
    </Suspense>
  );
}
