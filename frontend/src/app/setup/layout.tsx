import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";

async function RequireUser() {
  await getCurrentUser();
  return null;
}

export default function SetupLayout({ children }: LayoutProps<"/setup">) {
  return (
    <>
      <Suspense fallback={null}>
        <RequireUser />
      </Suspense>
      {children}
    </>
  );
}
