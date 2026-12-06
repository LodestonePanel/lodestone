"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function Home() {
  const router = useRouter();
  const loggedIn = true;

  const destination = loggedIn ? "/dashboard" : "/login";
  const label = loggedIn ? "Dashboard" : "Login";

  useEffect(() => {
    const timer = setTimeout(() => {
      router.replace(destination);
    }, 800);

    return () => clearTimeout(timer);
  }, [router, destination]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-muted/40 p-4 font-sans">
      <Card className="w-full max-w-md shadow-sm">
        <CardHeader className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
          <CardTitle className="font-pixel text-2xl tracking-tight">
            Redirecting you...
          </CardTitle>
          <CardDescription>
            Taking you to your{" "}
            <span className="font-medium text-foreground">{label}</span> page.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex justify-center">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
          </div>
        </CardContent>

        <CardFooter className="flex justify-center pt-2">
          <Button
            variant="ghost"
            size="sm"
            nativeButton={false}
            className="gap-1.5 text-muted-foreground"
            render={<Link href={destination} />}
          >
            Continue manually
            <ArrowRight className="h-4 w-4" />
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
