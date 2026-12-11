import { UsageInstrumentation } from "@/components/usage-instrumentation";
import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";

const onest = localFont({
  src: "./fonts/Onest-Variable.ttf",
  variable: "--font-onest",
  weight: "100 900",
  style: "normal",
  display: "swap",
});

const schibstedGrotesk = localFont({
  src: "./fonts/SchibstedGrotesk-Variable.ttf",
  variable: "--font-schibsted",
  weight: "400 900",
  style: "normal",
  display: "swap",
});

const spaceMono = localFont({
  src: [
    { path: "./fonts/SpaceMono-Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/SpaceMono-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-space-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Clockit Admin",
  description: "Employee, agency, and attendance management for Interactive Digital",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${onest.variable} ${schibstedGrotesk.variable} ${spaceMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col font-sans">
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
          <UsageInstrumentation />
          {children}
          <Toaster position="top-right" richColors />
        </ThemeProvider>
      </body>
    </html>
  );
}
