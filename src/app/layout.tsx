import type { Metadata } from "next";
import "./globals.css";
import { Geist } from "next/font/google";

import { Toaster } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "Prairieforge Order Intake",
  description: "Demo: customer PO intake with human review",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={cn("h-full antialiased", "font-sans", geist.variable)}>
      <body className="flex min-h-full flex-col bg-background">
        {children}
        <Toaster position="top-right" />
      </body>
    </html>
  );
}
