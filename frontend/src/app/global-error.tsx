"use client";

import { Alert01Icon, RotateCcwIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#fafafa",
          color: "#18181b",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <span
            style={{
              display: "grid",
              placeItems: "center",
              width: 48,
              height: 48,
              margin: "0 auto",
              borderRadius: 12,
              background: "#fee2e2",
              color: "#b91c1c",
            }}
          >
            <HugeiconsIcon icon={Alert01Icon} className="size-6" />
          </span>
          <h1 style={{ fontSize: 20, marginTop: 16 }}>The panel crashed</h1>
          <p style={{ color: "#71717a", lineHeight: 1.6 }}>
            {error.message || "An unexpected error occurred while rendering."}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 16,
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "10px 16px",
              borderRadius: 8,
              border: 0,
              background: "#18181b",
              color: "#fff",
              cursor: "pointer",
            }}
          >
            <HugeiconsIcon icon={RotateCcwIcon} className="size-4" />
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
