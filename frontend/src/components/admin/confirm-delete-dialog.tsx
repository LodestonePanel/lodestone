"use client";

import { LoaderCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ReactNode, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Destructive confirmation used by the admin tables. `onConfirm` should throw
 * to keep the dialog open (it reports its own error); resolving closes it.
 */
export function ConfirmDeleteDialog({
  open,
  title,
  description,
  action,
  onConfirm,
  onClose,
  confirmDisabled = false,
  children,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  action: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  /** Keeps the action disabled, e.g. until a required choice is made. */
  confirmDisabled?: boolean;
  /** Extra content between the description and the buttons. */
  children?: ReactNode;
}) {
  const [pending, setPending] = useState(false);

  async function confirm() {
    setPending(true);
    try {
      await onConfirm();
      onClose();
    } catch {
      // The caller already showed the error; leave the dialog open.
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending || confirmDisabled}
            onClick={() => void confirm()}
          >
            {pending && (
              <HugeiconsIcon
                icon={LoaderCircleIcon}
                className="animate-spin"
                data-icon="inline-start"
              />
            )}
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
