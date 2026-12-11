"use client";

import { useCallback, useRef, useState } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";

import { useAuth } from "@/components/auth-provider";
import { UserAvatar } from "@/components/user-avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { changePassword, deleteAvatar, updateProfile, uploadAvatar } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/toast";

export function ProfileSettings() {
  const { user, setUser } = useAuth();
  const [displayName, setDisplayName] = useState(user.displayName || user.username);
  const [username, setUsername] = useState(user.username);
  const [email, setEmail] = useState(user.email);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const onAvatarSelected = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        notifyError("Choose an image file.", "Invalid file");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        notifyError("The image must be 5 MiB or smaller.", "Image too large");
        return;
      }
      setAvatarBusy(true);
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.addEventListener("load", () => resolve(String(reader.result)), { once: true });
          reader.addEventListener("error", () => reject(new Error("Could not read the image.")), {
            once: true,
          });
          reader.readAsDataURL(file);
        });
        setUser(await uploadAvatar(dataUrl));
        notifySuccess("Your profile picture has been updated.", "Picture updated");
      } catch (cause) {
        notifyError(
          cause instanceof Error ? cause.message : "Could not upload the picture.",
          "Upload failed",
        );
      } finally {
        setAvatarBusy(false);
      }
    },
    [setUser],
  );

  async function removeAvatar() {
    setAvatarBusy(true);
    try {
      await deleteAvatar();
      setUser({ ...user, avatarUrl: null });
      notifySuccess("Your profile picture has been removed.", "Picture removed");
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not remove the picture.",
        "Removal failed",
      );
    } finally {
      setAvatarBusy(false);
    }
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileBusy(true);
    try {
      setUser(await updateProfile({ displayName, username, email }));
      notifySuccess("Your profile has been saved.", "Profile updated");
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not save your profile.",
        "Update failed",
      );
    } finally {
      setProfileBusy(false);
    }
  }

  async function savePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      notifySuccess("Your password has been changed.", "Password updated");
    } catch (cause) {
      notifyError(
        cause instanceof Error ? cause.message : "Could not change your password.",
        "Update failed",
      );
    } finally {
      setPasswordBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Profile picture</CardTitle>
          <CardDescription>
            Shown next to your name in the panel. PNG or JPEG, up to 5 MiB — resized to 256×256.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-4">
          <UserAvatar user={user} className="size-16 text-xl" />
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(event) => void onAvatarSelected(event)}
          />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => fileInput.current?.click()} disabled={avatarBusy}>
              {avatarBusy ? (
                <Loader2 className="animate-spin motion-reduce:animate-none" />
              ) : (
                <Camera />
              )}
              Upload picture
            </Button>
            <Button
              variant="outline"
              onClick={() => void removeAvatar()}
              disabled={avatarBusy || !user.avatarUrl}
            >
              <Trash2 />
              Remove
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Account details</CardTitle>
          <CardDescription>How you appear to other users on this panel.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(event) => void saveProfile(event)} className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="profile-display-name">Display name</Label>
              <Input
                id="profile-display-name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                maxLength={64}
                required
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="profile-username">Username</Label>
              <Input
                id="profile-username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                maxLength={32}
                required
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="profile-email">Email</Label>
              <Input
                id="profile-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Optional"
                maxLength={254}
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={profileBusy}>
                {profileBusy && <Loader2 className="animate-spin motion-reduce:animate-none" />}
                Save profile
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
          <CardDescription>
            Enter your current password, then choose a new one with at least 8 characters.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(event) => void savePassword(event)}
            className="grid gap-4 sm:grid-cols-2"
          >
            <div className="grid gap-1.5">
              <Label htmlFor="profile-current-password">Current password</Label>
              <Input
                id="profile-current-password"
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
                maxLength={128}
                required
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="profile-new-password">New password</Label>
              <Input
                id="profile-new-password"
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
              />
            </div>
            <Separator className="sm:col-span-2" />
            <div className="sm:col-span-2">
              <Button type="submit" disabled={passwordBusy}>
                {passwordBusy && <Loader2 className="animate-spin motion-reduce:animate-none" />}
                Change password
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
