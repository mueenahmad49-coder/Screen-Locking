
"use client";

import { ThemeProvider } from "@/app/components/theme-provider";
import { AuthProvider } from "@/app/context/auth-context";

export function Providers({ children }: { children: React.ReactNode }) {
  return <ThemeProvider><AuthProvider>{children}</AuthProvider></ThemeProvider>;
}
