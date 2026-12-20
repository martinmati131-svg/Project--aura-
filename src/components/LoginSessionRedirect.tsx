"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/useSession";

export function LoginSessionRedirect() {
  const router = useRouter();
  const { loading, authenticated } = useSession();

  useEffect(() => {
    if (!loading && authenticated) {
      router.replace("/dashboard");
    }
  }, [loading, authenticated, router]);

  return null;
}
