"use client";

import { useState } from "react";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface DatePickerProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "onChange" | "value"
  > {
  placeholder?: string;
  minDate?: Date;
  maxDate?: Date;
  format?: (date: Date) => string;
  onChange?: (date: Date | undefined) => void;
}

export function DatePicker({
  placeholder = "Select date",
  disabled,
  minDate,
  maxDate,
  format = (date) => date.toLocaleDateString(),
  onChange,
  className,
  ...props
}: DatePickerProps) {
  const [selected, setSelected] = useState<Date | undefined>(undefined);
  const [open, setOpen] = useState(false);

  const handleSelect = (date: Date) => {
    setSelected(date);
    setOpen(false);
    onChange?.(date);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        nativeButton={false}
        render={
          <input
            type="text"
            placeholder={placeholder}
            disabled={disabled}
            readOnly
            className={cn(
              "flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
              className,
            )}
            {...props}
            value={selected ? format(selected) : ""}
          />
        }
      />
      <PopoverContent align="start" sideOffset={5}>
        <Calendar
          selected={selected}
          onSelect={handleSelect}
          fromDate={minDate}
          toDate={maxDate}
        />
      </PopoverContent>
    </Popover>
  );
}
