import React from "react";
import type { Metadata } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/ToastProvider";
import { ParkTwinProvider } from "@/context/ParkTwinContext";
import { JiraShell } from "@/components/JiraShell";

export const metadata: Metadata = {
  title: "ParkTwin — Smart Parking Finder & What-If Planner for Jira",
  description:
    "Find a suitable free bay in a simulated car park, test row closures by bay type and hour, and record traceable decisions on Jira work items.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F7F8F9] text-[#172B4D]">
        <ToastProvider>
          <ParkTwinProvider>
            <JiraShell>{children}</JiraShell>
          </ParkTwinProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
