"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto mt-16 flex max-w-md flex-col items-center text-center">
      <div className="flex size-11 items-center justify-center rounded-lg border border-danger-600/20 bg-danger-50 text-danger-600">
        <AlertTriangle className="size-5" />
      </div>
      <h2 className="mt-4 text-lg font-semibold">This page could not load</h2>
      <p className="mt-1 text-sm text-fg-muted">Something went wrong on our side. Your data is safe. Try again, and contact support if it keeps happening.</p>
      <Button className="mt-5" onClick={reset}>Try again</Button>
    </div>
  );
}
