"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useParams } from "next/navigation";
import { getServices } from "@/lib/api";
import type { Service } from "@/lib/types";
import { ServiceEditor } from "@/components/service-editor";

export const dynamic = "force-dynamic";

export default function EditServicePage() {
  const params = useParams();
  const key = params.key as string;
  const [service, setService] = useState<Service | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    getServices()
      .then((services) => {
        const found = services.find((s) => s.key === key);
        if (found) {
          setService(found);
        } else {
          setNotFound(true);
        }
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [key]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="flex h-60 items-center justify-center">
          <Loader2 className="size-8 animate-spin motion-reduce:animate-none text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (notFound || !service) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="text-center py-12">
          <h1 className="font-pixel text-4xl leading-none tracking-tight sm:text-5xl">
            Service not found
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            The service <code className="font-mono">{key}</code> does not exist.
          </p>
        </div>
      </div>
    );
  }

  return <ServiceEditor initialService={service} />;
}
