"use client";

import { LoaderCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type FormEvent, useCallback, useRef, useState } from "react";
import { RequiredMark } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { nameError } from "@/lib/files";

type FileNameDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  submitLabel: string;
  initialName?: string;
  /** Resolve with an error message to keep the dialog open. */
  onSubmit: (name: string) => Promise<string | null>;
};

/** Asks for a file or folder name: new file, new folder, rename. */
export function FileNameDialog({
  open,
  onOpenChange,
  ...props
}: FileNameDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Remount per opening so the form starts fresh. */}
        {open && <NameForm {...props} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function NameForm({
  title,
  description,
  submitLabel,
  initialName = "",
  onSubmit,
  onDone,
}: Omit<FileNameDialogProps, "open" | "onOpenChange"> & {
  onDone: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const focusError = useCallback(
    (node: HTMLElement | null) => node?.focus(),
    [],
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid = nameError(name);
    if (invalid) {
      setError(invalid);
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    const failure = await onSubmit(name.trim());
    setPending(false);
    if (failure) {
      setError(failure);
    } else {
      onDone();
    }
  }

  // Select the name without its extension, like file browsers do.
  function selectBaseName(input: HTMLInputElement | null) {
    if (!input || !initialName) {
      return;
    }
    const dot = initialName.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : initialName.length);
  }

  return (
    <form method="post" onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="file-name">
          Name
          <RequiredMark />
        </Label>
        <Input
          id="file-name"
          name="name"
          ref={(input) => {
            inputRef.current = input;
            selectBaseName(input);
          }}
          required
          autoFocus
          autoComplete="off"
          spellCheck={false}
          maxLength={255}
          value={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "file-name-error" : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
        />
        {error && (
          <p
            id="file-name-error"
            role="alert"
            aria-live="polite"
            tabIndex={-1}
            ref={focusError}
            className="text-sm text-destructive outline-none"
          >
            {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && (
            <HugeiconsIcon
              icon={LoaderCircleIcon}
              className="animate-spin"
              data-icon="inline-start"
            />
          )}
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
