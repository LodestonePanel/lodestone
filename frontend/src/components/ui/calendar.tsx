"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { cn } from "@/lib/utils";

const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A small single-date calendar used by the date picker. */
export function Calendar({
  selected,
  onSelect,
  fromDate,
  toDate,
  disabled,
  className,
}: {
  selected?: Date;
  onSelect?: (date: Date) => void;
  fromDate?: Date;
  toDate?: Date;
  disabled?: (date: Date) => boolean;
  className?: string;
}) {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [view, setView] = useState<"days" | "months" | "years">("days");

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const currentYear = month.getFullYear();
  const currentMonth = month.getMonth();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const firstDayOfMonth = new Date(currentYear, currentMonth, 1).getDay();
  const prevMonthDays = new Date(currentYear, currentMonth, 0).getDate();

  const isDisabled = (date: Date) =>
    Boolean(disabled?.(date)) ||
    Boolean(fromDate && date < fromDate) ||
    Boolean(toDate && date > toDate);

  const isSelected = (date: Date) =>
    selected !== undefined && date.toDateString() === selected.toDateString();

  const isToday = (date: Date) => date.toDateString() === today.toDateString();

  const handleDayClick = (day: number) => {
    const date = new Date(currentYear, currentMonth, day);
    if (!isDisabled(date)) onSelect?.(date);
  };

  const yearStart = Math.floor(currentYear / 12) * 12;
  const years = Array.from({ length: 12 }, (_, i) => yearStart + i);

  if (view === "months") {
    return (
      <div className={cn("p-4 space-y-4", className)}>
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setMonth(new Date(currentYear - 1, currentMonth, 1))}
            className="rounded-md p-1 transition-colors hover:bg-accent"
            aria-label="Previous year"
          >
            <HugeiconsIcon icon={ChevronLeftIcon} className="size-4" />
          </button>
          <span className="font-medium">{currentYear}</span>
          <button
            type="button"
            onClick={() => setMonth(new Date(currentYear + 1, currentMonth, 1))}
            className="rounded-md p-1 transition-colors hover:bg-accent"
            aria-label="Next year"
          >
            <HugeiconsIcon icon={ChevronRightIcon} className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {months.map((name, index) => (
            <button
              key={name}
              type="button"
              onClick={() => {
                setMonth(new Date(currentYear, index, 1));
                setView("days");
              }}
              className={cn(
                "rounded-md p-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground",
                currentMonth === index && "bg-primary text-primary-foreground",
              )}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (view === "years") {
    return (
      <div className={cn("p-4 space-y-4", className)}>
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setMonth(new Date(yearStart - 12, currentMonth, 1))}
            className="rounded-md p-1 transition-colors hover:bg-accent"
            aria-label="Previous decade"
          >
            <HugeiconsIcon icon={ChevronLeftIcon} className="size-4" />
          </button>
          <span className="font-medium">
            {yearStart} – {yearStart + 11}
          </span>
          <button
            type="button"
            onClick={() => setMonth(new Date(yearStart + 12, currentMonth, 1))}
            className="rounded-md p-1 transition-colors hover:bg-accent"
            aria-label="Next decade"
          >
            <HugeiconsIcon icon={ChevronRightIcon} className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {years.map((year) => (
            <button
              key={year}
              type="button"
              onClick={() => {
                setMonth(new Date(year, currentMonth, 1));
                setView("days");
              }}
              className={cn(
                "rounded-md p-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground",
                currentYear === year && "bg-primary text-primary-foreground",
              )}
            >
              {year}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("p-4 space-y-4", className)}>
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMonth(new Date(currentYear, currentMonth - 1, 1))}
          className="rounded-md p-1 transition-colors hover:bg-accent"
          aria-label="Previous month"
        >
          <HugeiconsIcon icon={ChevronLeftIcon} className="size-4" />
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setView("months")}
            className="rounded-md px-2 py-1 text-sm font-medium transition-colors hover:bg-accent"
          >
            {months[currentMonth]}
          </button>
          <button
            type="button"
            onClick={() => setView("years")}
            className="rounded-md px-2 py-1 text-sm font-medium transition-colors hover:bg-accent"
          >
            {currentYear}
          </button>
        </div>
        <button
          type="button"
          onClick={() => setMonth(new Date(currentYear, currentMonth + 1, 1))}
          className="rounded-md p-1 transition-colors hover:bg-accent"
          aria-label="Next month"
        >
          <HugeiconsIcon icon={ChevronRightIcon} className="size-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-0 text-center text-xs font-medium text-muted-foreground">
        {weekdays.map((day) => (
          <div key={day} className="py-1">
            {day}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-0">
        {Array.from({ length: firstDayOfMonth }).map((_, i) => {
          const day = prevMonthDays - firstDayOfMonth + i + 1;
          return (
            <button
              key={`prev-${day}`}
              type="button"
              disabled
              className="h-9 w-full text-xs text-muted-foreground/50 hover:bg-transparent"
            >
              {day}
            </button>
          );
        })}
        {Array.from({ length: daysInMonth }).map((_, i) => {
          const day = i + 1;
          const date = new Date(currentYear, currentMonth, day);
          return (
            <button
              key={day}
              type="button"
              onClick={() => handleDayClick(day)}
              disabled={isDisabled(date)}
              className={cn(
                "relative h-9 w-full text-xs font-medium transition-colors hover:bg-accent hover:text-accent-foreground",
                isDisabled(date) &&
                  "cursor-not-allowed text-muted-foreground/50",
                isSelected(date) && "bg-primary text-primary-foreground",
                isToday(date) &&
                  "font-bold ring-2 ring-primary ring-offset-2 ring-offset-background",
              )}
            >
              {day}
            </button>
          );
        })}
        {Array.from(
          { length: 42 - firstDayOfMonth - daysInMonth },
          (_, i) => i + 1,
        ).map((day) => (
          <button
            key={`next-${day}`}
            type="button"
            disabled
            className="h-9 w-full text-xs text-muted-foreground/50 hover:bg-transparent"
          >
            {day}
          </button>
        ))}
      </div>
    </div>
  );
}
