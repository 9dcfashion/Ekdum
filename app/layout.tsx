import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { NavigationProgress } from "@/components/navigation-progress";
import { Providers } from "@/components/providers";
import { env } from "@/lib/env";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL(env.appUrl),
  title: { default: "Sethly: simple billing and stock for Indian businesses", template: "%s · Sethly" },
  description:
    "Sethly is the simple way to run your shop or café: GST bills, table and counter orders, kitchen screen, stock, staff and daily sales on your phone, tablet or computer.",
  applicationName: "Sethly",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Sethly", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#191D3D",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${jakarta.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {/* useSearchParams needs a Suspense boundary so pages can still render statically. */}
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
