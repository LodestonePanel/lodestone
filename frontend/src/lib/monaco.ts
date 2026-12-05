import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";

/** Bundle Monaco locally instead of letting the React wrapper load it from a CDN. */
loader.config({ monaco });

type MonacoEnvironmentShim = {
  getWorker?: (moduleId: string, label: string) => Worker;
};

if (typeof window !== "undefined") {
  const scope = globalThis as typeof globalThis & {
    MonacoEnvironment?: MonacoEnvironmentShim;
  };
  if (!scope.MonacoEnvironment) scope.MonacoEnvironment = {};
  if (!scope.MonacoEnvironment.getWorker) {
    scope.MonacoEnvironment.getWorker = (_moduleId, label) => {
      if (label === "editorWorkerService") {
        return new Worker(
          new URL("monaco-editor/editor/editor.worker.js", import.meta.url),
          { type: "module" },
        );
      }
      // Only syntax highlighting is needed; language workers stay inert.
      const noop = () => {};
      return {
        onmessage: null,
        onerror: null,
        postMessage: noop,
        terminate: noop,
        addEventListener: noop,
        removeEventListener: noop,
        dispatchEvent: () => false,
      } as unknown as Worker;
    };
  }
}

export { monaco };
