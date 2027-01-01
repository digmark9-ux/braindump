import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  const verification = process.env.GOOGLE_SITE_VERIFICATION?.trim();
  return {
    title: "BrainDump — Describe it. Done.",
    description:
      "Turn any repetitive task into an automation with plain English. No code required.",
    ...(verification ? { verification: { google: verification } } : {}),
  };
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        {children}
        <footer className="site-footer">
          <span>BrainDump</span>
          <span aria-hidden="true">·</span>
          <Link href="/privacy">Privacy Policy</Link>
          <span aria-hidden="true">·</span>
          <Link href="/terms">Terms of Service</Link>
          <span aria-hidden="true">·</span>
          <a href="mailto:digmark9@gmail.com">Contact</a>
        </footer>
      </body>
    </html>
  );
}
