"use client";

import {
  type ComponentProps,
  createContext,
  type KeyboardEvent,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";

type TabsContextValue = {
  value: string;
  onValueChange: (value: string) => void;
  baseId: string;
  registerTrigger: (value: string) => void;
  unregisterTrigger: (value: string) => void;
};

const TabsContext = createContext<TabsContextValue | null>(null);

function useTabs() {
  const context = useContext(TabsContext);
  if (!context) {
    throw new Error("Tabs components must be rendered inside <Tabs>.");
  }
  return context;
}

/** Ids must be safe for both `aria-*` references and scroll anchors. */
function slug(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "-");
}

type TabsProps = Omit<ComponentProps<"div">, "value" | "defaultValue"> & {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
};

function Tabs({
  value: controlledValue,
  defaultValue,
  onValueChange,
  className,
  children,
  ...props
}: TabsProps) {
  const [internalValue, setInternalValue] = useState(defaultValue ?? "");
  const [order, setOrder] = useState<string[]>([]);
  const baseId = useId().replace(/:/g, "");
  const selected = controlledValue ?? internalValue;

  const change = useCallback(
    (next: string) => {
      if (controlledValue === undefined) setInternalValue(next);
      onValueChange?.(next);
    },
    [controlledValue, onValueChange],
  );

  const registerTrigger = useCallback((next: string) => {
    setOrder((current) =>
      current.includes(next) ? current : [...current, next],
    );
  }, []);

  const unregisterTrigger = useCallback((next: string) => {
    setOrder((current) => current.filter((item) => item !== next));
  }, []);

  // With no explicit value, select the first registered trigger so the tablist
  // always has one selected tab (required by the ARIA tab pattern).
  useEffect(() => {
    if (controlledValue === undefined && !internalValue && order.length > 0) {
      setInternalValue(order[0]);
    }
  }, [controlledValue, internalValue, order]);

  const context = useMemo<TabsContextValue>(
    () => ({
      value: selected,
      onValueChange: change,
      baseId,
      registerTrigger,
      unregisterTrigger,
    }),
    [selected, change, baseId, registerTrigger, unregisterTrigger],
  );

  return (
    <TabsContext.Provider value={context}>
      <div data-slot="tabs" className={className} {...props}>
        {children}
      </div>
    </TabsContext.Provider>
  );
}

function TabsList({ className, onKeyDown, ...props }: ComponentProps<"div">) {
  const { value, onValueChange } = useTabs();
  const listRef = useRef<HTMLDivElement>(null);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }

    const triggers = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]:not(:disabled)',
      ) ?? [],
    );
    if (triggers.length === 0) return;

    const active = document.activeElement;
    const focused =
      active instanceof HTMLButtonElement ? triggers.indexOf(active) : -1;
    let next = focused;
    if (next === -1) {
      next = triggers.findIndex((trigger) => trigger.dataset.value === value);
    }
    if (next === -1) next = 0;

    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = triggers.length - 1;
    else {
      const direction = event.key === "ArrowRight" ? 1 : -1;
      next = (next + direction + triggers.length) % triggers.length;
    }

    event.preventDefault();
    const target = triggers[next];
    target?.focus();
    if (target?.dataset.value) onValueChange(target.dataset.value);
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      data-slot="tabs-list"
      onKeyDown={handleKeyDown}
      className={cn(
        "inline-flex h-9 items-center gap-1 rounded-lg border bg-muted/50 p-1",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({
  value: tabValue,
  className,
  children,
  onClick,
  ...props
}: ComponentProps<"button"> & { value: string }) {
  const { value, onValueChange, baseId, registerTrigger, unregisterTrigger } =
    useTabs();
  const selected = value === tabValue;

  useEffect(() => {
    registerTrigger(tabValue);
    return () => unregisterTrigger(tabValue);
  }, [registerTrigger, unregisterTrigger, tabValue]);

  return (
    <button
      type="button"
      {...props}
      role="tab"
      id={`${baseId}-tab-${slug(tabValue)}`}
      data-slot="tabs-trigger"
      data-value={tabValue}
      data-state={selected ? "active" : "inactive"}
      aria-controls={`${baseId}-panel-${slug(tabValue)}`}
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) onValueChange(tabValue);
      }}
      className={cn(
        "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
        selected
          ? "bg-background text-foreground shadow-xs"
          : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}

function TabsContent({
  value: tabValue,
  className,
  children,
  ...props
}: ComponentProps<"div"> & { value: string }) {
  const { value, baseId } = useTabs();
  if (value !== tabValue) return null;

  return (
    <div
      role="tabpanel"
      id={`${baseId}-panel-${slug(tabValue)}`}
      aria-labelledby={`${baseId}-tab-${slug(tabValue)}`}
      data-slot="tabs-content"
      className={cn("rounded-xl", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
