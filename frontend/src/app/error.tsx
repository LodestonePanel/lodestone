"use client";

import { ErrorState } from "@/components/state-views";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorState
      title="We hit a snag"
      description={
        error.message
          ? `The panel couldn't finish that request: ${error.message}`
          : "The panel couldn't finish that request. Try again, or head back to your servers."
      }
      onRetry={reset}
    />
  );
}
