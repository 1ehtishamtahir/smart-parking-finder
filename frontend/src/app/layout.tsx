import React, { Suspense } from "react";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";
import { ToastProvider } from "@/components/ToastProvider";
import { Navbar } from "@/components/Navbar";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Smart Parking Finder — Find. Reserve. Park.",
  description:
    "Real-time parking discovery, smart recommendations, 6-hour occupancy forecasts, 10-minute atomic holds, and operator analytics.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0B1F3A]">
        <AuthProvider>
          <ToastProvider>
            <Suspense fallback={<div className="h-16 bg-[#0B1F3A]" />}>
              <Navbar />
            </Suspense>
            <main className="flex-1 flex flex-col">
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center p-8 text-sm text-[#64748B]">
                    Loading Smart Parking Finder...
                  </div>
                }
              >
                {children}
              </Suspense>
            </main>
          </ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
