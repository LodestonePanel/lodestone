"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Loader2, LogOut, Shield, User as UserIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { clearToken, getToken, setToken } from "@/lib/auth";
import { getMe, login as apiLogin, logout as apiLogout, register as apiRegister } from "@/lib/api";
import type { User } from "@/lib/types";

const PUBLIC_PATHS = new Set(["/login", "/register"]);

interface AuthContextValue {
  user: User;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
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
    if (!getToken()) {
      setLoading(false);
      return;
    }
    getMe()
      .then((current) => {
        if (active) setUser(current);
      })
      .catch(() => {
        clearToken();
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
      setToken(result.token);
      setUser(result.user);
      router.replace("/dashboard");
    },
    [router],
  );

  const register = useCallback(
    async (username: string, password: string) => {
      const result = await apiRegister(username, password);
      setToken(result.token);
      setUser(result.user);
      router.replace("/dashboard");
    },
    [router],
  );

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } catch {
      // A stale token is already useless; clear it locally either way.
    }
    clearToken();
    setUser(null);
    router.replace("/login");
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
    <AuthContext.Provider value={{ user: user as User, login, register, logout }}>
      {user && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-2.5 sm:px-6">
          <Link href="/dashboard" className="font-pixel text-lg tracking-tight">
            Lodestone
          </Link>
          <div className="flex items-center gap-2">
            <UserIcon className="size-3.5 text-muted-foreground" />
            <span className="text-sm font-medium">{user.username}</span>
            {user.role === "admin" && (
              <Badge variant="secondary" className="gap-1 font-mono text-[11px]">
                <Shield className="size-3" />
                admin
              </Badge>
            )}
            <Button variant="ghost" size="sm" onClick={() => void logout()}>
              <LogOut data-icon="inline-start" />
              Log out
            </Button>
          </div>
        </header>
      )}
      {children}
    </AuthContext.Provider>
  );
}
