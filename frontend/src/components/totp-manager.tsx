"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, ScanQrCode, Shield, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { disableTotp, enableTotp, getTotpSetup, getTotpStatus } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/toast";
import type { TotpSetupResponse, TotpStatus } from "@/lib/types";

export function TotpManager() {
  const [status, setStatus] = useState<TotpStatus>({ enabled: false });
  const [setup, setSetup] = useState<TotpSetupResponse | null>(null);
  const [code, setCode] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const result = await getTotpStatus();
      setStatus(result);
    } catch (cause) {
      notifyError(cause instanceof Error ? cause.message : "Could not load 2FA status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function openSetup() {
    setBusy(true);
    try {
      const result = await getTotpSetup();
      setSetup(result);
      setCode("");
      setSetupOpen(true);
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not start 2FA setup.",
        "Setup failed",
      );
    } finally {
      setBusy(false);
    }
  }

  function closeSetup() {
    if (busy) return;
    setSetupOpen(false);
    setSetup(null);
    setCode("");
  }

  async function confirmSetup() {
    if (!setup || !code.trim() || code.length !== 6) return;
    setBusy(true);
    try {
      await enableTotp(setup.secret, code.trim());
      setSetupOpen(false);
      setSetup(null);
      setCode("");
      notifySuccess("Authenticator app is now enabled.", "2FA enabled");
      await refresh();
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not enable 2FA.",
        "Enable failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    if (!disableCode.trim() || disableCode.length !== 6) return;
    setBusy(true);
    try {
      await disableTotp(disableCode.trim());
      setDisableOpen(false);
      setDisableCode("");
      notifySuccess("Authenticator app has been disabled.", "2FA disabled");
      await refresh();
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not disable 2FA.",
        "Disable failed",
      );
    } finally {
      setBusy(false);
    }
  }

  function closeDisable() {
    if (busy) return;
    setDisableOpen(false);
    setDisableCode("");
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="size-4" />
            Authenticator App (TOTP)
          </CardTitle>
          <CardDescription>
            Add a second factor using an authenticator app like Google Authenticator, Proton Auth,
            or 1Password.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> Loading…
            </p>
          ) : !status.enabled ? (
            <Button onClick={() => void openSetup()} disabled={busy}>
              {busy ? (
                <Loader2 className="animate-spin motion-reduce:animate-none" />
              ) : (
                <ScanQrCode className="size-4" />
              )}
              Set up authenticator app
            </Button>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">Enabled</p>
                  <p className="text-xs text-muted-foreground">
                    Your authenticator app is active and required for every sign-in.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-500">
                  <CheckCircle2 className="size-3" />
                  Active
                </span>
              </div>
              <Separator />
              <Button variant="destructive" onClick={() => setDisableOpen(true)}>
                <Trash2 />
                Disable 2FA
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={setupOpen}
        onOpenChange={(open) => {
          if (!open) closeSetup();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set up authenticator app</DialogTitle>
            <DialogDescription>
              Scan the QR code with your authenticator app, then enter the 6-digit code it shows to
              confirm.
            </DialogDescription>
          </DialogHeader>
          {setup && (
            <div className="space-y-5">
              <div className="rounded-lg border bg-card p-4 text-center">
                <img
                  src={`data:image/png;base64,${setup.qrCodeBase64}`}
                  alt="TOTP QR Code"
                  className="mx-auto max-w-xs rounded border"
                />
                <p className="mt-3 text-xs text-muted-foreground">
                  Can't scan? Enter this secret manually:
                </p>
                <p className="mt-1 break-all font-mono text-sm font-medium">{setup.secret}</p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="totp-code">6-digit code</Label>
                <Input
                  id="totp-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="123456"
                  maxLength={6}
                  required
                  autoComplete="one-time-code"
                  disabled={busy}
                  className="text-center font-mono text-2xl tracking-widest"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={closeSetup} disabled={busy}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => void confirmSetup()}
                  disabled={busy || code.length !== 6}
                >
                  {busy && <Loader2 className="animate-spin motion-reduce:animate-none" />}
                  Enable 2FA
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={disableOpen}
        onOpenChange={(open) => {
          if (!open) closeDisable();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disable 2FA</DialogTitle>
            <DialogDescription>
              Enter a 6-digit code from your authenticator app to confirm. Sign-in will no longer
              require a second factor.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            <div className="grid gap-1.5">
              <Label htmlFor="totp-code-disable">6-digit code</Label>
              <Input
                id="totp-code-disable"
                value={disableCode}
                onChange={(event) => setDisableCode(event.target.value)}
                placeholder="123456"
                maxLength={6}
                required
                autoComplete="one-time-code"
                disabled={busy}
                className="text-center font-mono text-2xl tracking-widest"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={closeDisable} disabled={busy}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void disable()}
                disabled={busy || disableCode.length !== 6}
              >
                {busy && <Loader2 className="animate-spin motion-reduce:animate-none" />}
                Disable 2FA
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
