
import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/app/components/providers";

// Resolve appearance before hydration; preference never leaves this browser.
const appearanceScript = '(()=>{let t="system";try{t=localStorage.getItem("proctorcontest.theme")||"system"}catch{};if(t!=="dark"&&t!=="light")t="system";document.documentElement.dataset.pcTheme=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches)?"dark":"light"})();';

export const metadata: Metadata = {
  title: "ProctorContest | Assessment Platform",
  description: "Online contests, secure assessments and results.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: appearanceScript }} /></head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
