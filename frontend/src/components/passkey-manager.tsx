"use client";

import { useCallback, useEffect, useState } from "react";
import { Fingerprint, Loader2, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  deletePasskey,
  finishPasskeyRegistration,
  listPasskeys,
  startPasskeyRegistration,
} from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/toast";
import type { Passkey } from "@/lib/types";
import { createPasskey, isWebAuthnSupported } from "@/lib/webauthn";

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

export function PasskeyManager() {
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const supported = isWebAuthnSupported();

  const refresh = useCallback(async () => {
    try {
      const result = await listPasskeys();
      setPasskeys(result.passkeys);
    } catch (cause) {
      notifyError(cause instanceof Error ? cause.message : "Could not load passkeys.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function addPasskey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const { challenge } = await startPasskeyRegistration(name.trim());
      const credential = await createPasskey(challenge);
      await finishPasskeyRegistration(credential);
      setName("");
      notifySuccess("Your passkey is ready to use.", "Passkey added");
      await refresh();
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not add a passkey.",
        "Passkey registration failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function removePasskey(id: string) {
    setBusy(true);
    try {
      await deletePasskey(id);
      notifySuccess("The passkey has been removed.", "Passkey deleted");
      await refresh();
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not remove the passkey.",
        "Deletion failed",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Fingerprint className="size-4" />
          Passkeys
        </CardTitle>
        <CardDescription>
          Sign in without a password using your device, security key, or password manager.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!supported && (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            This browser does not support passkeys. Try a recent version of Chrome, Safari, Edge, or
            Firefox.
          </p>
        )}

        <form
          onSubmit={(event) => void addPasskey(event)}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="grid min-w-48 flex-1 gap-1.5">
            <Label htmlFor="passkey-name">Passkey name</Label>
            <Input
              id="passkey-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Laptop fingerprint"
              maxLength={64}
              required
              disabled={!supported || busy}
            />
          </div>
          <Button type="submit" disabled={!supported || busy || !name.trim()}>
            {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <Plus />}
            Add passkey
          </Button>
        </form>

        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> Loading…
          </p>
        ) : passkeys.length === 0 ? (
          <p className="text-sm text-muted-foreground">No passkeys registered yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border">
            {passkeys.map((passkey) => (
              <li key={passkey.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{passkey.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Added {formatDate(passkey.createdAt)}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => void removePasskey(passkey.id)}
                  disabled={busy}
                  aria-label={`Delete ${passkey.name}`}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
