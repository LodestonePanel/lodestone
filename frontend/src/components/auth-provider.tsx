"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ChevronDown, Loader2, LogOut, Settings as SettingsIcon } from "lucide-react";

import { ThemeToggle } from "@/components/theme-toggle";
import { UserAvatar } from "@/components/user-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  finishDiscoverableLogin,
  finishPasskeyLogin,
  getMe,
  login as apiLogin,
  logout as apiLogout,
  register as apiRegister,
  startDiscoverableLogin,
  startPasskeyLogin,
  verifyTotpLogin as apiVerifyTotpLogin,
} from "@/lib/api";
import type { PasskeyCredentialJSON, User } from "@/lib/types";
import { getPasskey } from "@/lib/webauthn";

const PUBLIC_PATHS = new Set(["/login", "/register"]);

interface AuthContextValue {
  user: User;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
  loginWithPasskey: (username: string) => Promise<void>;
  loginWithDiscoverablePasskey: () => Promise<void>;
  completeDiscoverableLogin: (credential: PasskeyCredentialJSON, authId: string) => Promise<void>;
  verifyTotpLogin: (username: string, code: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  setUser: (user: User) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    // The backend owns the session in an HttpOnly cookie; ask it who is signed
    // in on mount, whether this is a fresh load or a backend restart.
    getMe()
      .then((current) => {
        if (active) setUser(current);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const isPublic = PUBLIC_PATHS.has(pathname);

  useEffect(() => {
    if (loading) return;
    if (!user && !isPublic) router.replace("/login");
    else if (user && isPublic) router.replace("/dashboard");
  }, [loading, user, isPublic, router]);

  const login = useCallback(
    async (username: string, password: string) => {
      const result = await apiLogin(username, password);
      if (result.totpRequired && result.username) {
        // TOTP required - throw a special error to trigger the TOTP UI
        const error = new Error("TOTP_REQUIRED") as Error & { username: string };
        error.username = result.username;
        throw error;
      }
      if (!result.user) throw new Error("Sign in failed.");
      setUser(result.user);
      router.replace("/dashboard");
    },
    [router],
  );

  const register = useCallback(
    async (username: string, password: string) => {
      const result = await apiRegister(username, password);
      setUser(result.user);
      router.replace("/dashboard");
    },
    [router],
  );

  const loginWithPasskey = useCallback(
    async (username: string) => {
      const { challenge, authId } = await startPasskeyLogin(username);
      const credential = await getPasskey(challenge);
      const result = await finishPasskeyLogin(credential, authId);
      setUser(result.user);
      router.replace("/dashboard");
    },
    [router],
  );

  const completeDiscoverableLogin = useCallback(
    async (credential: PasskeyCredentialJSON, authId: string) => {
      const result = await finishDiscoverableLogin(credential, authId);
      setUser(result.user);
      router.replace("/dashboard");
    },
    [router],
  );

  const loginWithDiscoverablePasskey = useCallback(async () => {
    const { challenge, authId } = await startDiscoverableLogin();
    const credential = await getPasskey(challenge);
    await completeDiscoverableLogin(credential, authId);
  }, [completeDiscoverableLogin]);

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } catch {
      // The backend clears its cookie on logout; treat a failed call as signed
      // out locally as well.
    }
    setUser(null);
    router.replace("/login");
  }, [router]);

  const verifyTotpLogin = useCallback(
    async (username: string, code: string) => {
      const result = await apiVerifyTotpLogin(username, code);
      setUser(result.user);
      router.replace("/dashboard");
    },
    [router],
  );

  const refreshUser = useCallback(async () => {
    try {
      const current = await getMe();
      setUser(current);
    } catch {
      // Keep the current user if the refresh fails.
    }
  }, []);

  const navigateSettings = useCallback(() => {
    router.push("/settings");
  }, [router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="size-8 animate-spin text-muted-foreground motion-reduce:animate-none" />
      </div>
    );
  }

  if (!user && !isPublic) return null;
  if (user && isPublic) return null;

  return (
    <AuthContext.Provider
      value={{
        user: user as User,
        login,
        register,
        loginWithPasskey,
        loginWithDiscoverablePasskey,
        completeDiscoverableLogin,
        verifyTotpLogin,
        refreshUser,
        setUser,
        logout,
      }}
    >
      {user && (
        <header className="sticky top-0 z-50 flex h-12 shrink-0 items-center justify-between gap-3 border-b bg-background/95 px-4 backdrop-blur supports-backdrop-filter:bg-background/80 sm:px-6">
          <Link
            href="/dashboard"
            className="font-pixel text-base tracking-tight text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Lodestone
          </Link>
          <div className="flex items-center gap-0.5">
            <ThemeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger className="group/profile flex items-center gap-2 rounded-md px-1.5 py-1 text-sm text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-accent data-[popup-open]:text-foreground">
                <UserAvatar user={user} className="size-6 text-[10px]" />
                <span className="hidden font-medium sm:inline">
                  {user.displayName || user.username}
                </span>
                <ChevronDown className="size-3 transition-transform duration-200 group-aria-expanded/profile:rotate-180" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={6} className="w-56">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="flex items-center gap-2.5 py-2">
                    <UserAvatar user={user} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium text-foreground">
                        {user.displayName || user.username}
                      </span>
                      <span className="truncate text-xs font-normal text-muted-foreground">
                        @{user.username}
                      </span>
                    </span>
                  </DropdownMenuLabel>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={navigateSettings}>
                  <SettingsIcon data-icon="inline-start" />
                  Settings
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => void logout()}>
                  <LogOut data-icon="inline-start" />
                  Log out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
      )}
      {children}
    </AuthContext.Provider>
  );
}
