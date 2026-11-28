import type { CSSProperties } from "react";
import { parseTerminalLine } from "@/lib/terminal";

/** Renders one raw log line with its ANSI and Minecraft colours applied. */
export function TerminalLine({ text }: { text: string }) {
  const segments = parseTerminalLine(text);

  // Plain lines are the common case; skip the extra spans for them.
  if (segments.length === 1 && Object.keys(segments[0].style).length === 0) {
    return <>{segments[0].text}</>;
  }

  return (
    <>
      {segments.map((segment) => (
        <span key={segment.id} style={segment.style as CSSProperties}>
          {segment.text}
        </span>
      ))}
    </>
  );
}
