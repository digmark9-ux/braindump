import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service — BrainDump",
  description: "Terms of Service for using BrainDump with Google Workspace.",
};

export default function TermsPage() {
  return (
    <main className="container legal-page">
      <div className="legal-top">
        <Link href="/" className="brand" style={{ textDecoration: "none" }}>
          BrainDump
        </Link>
        <Link href="/" className="link-btn">
          ← Back to app
        </Link>
      </div>

      <article className="legal-article">
        <h1>Terms of Service</h1>
        <p className="legal-meta">
          Effective date: January 2, 2027 · App URL:{" "}
          <a href="https://braindump-3mew.vercel.app">https://braindump-3mew.vercel.app</a>
        </p>

        <p>
          By accessing or using BrainDump (&ldquo;the Service&rdquo;), you agree to these Terms of
          Service. If you do not agree, do not use the Service.
        </p>

        <h2>1. Description of Service</h2>
        <p>
          BrainDump lets you describe tasks and recurring workflows in plain English and execute
          them against your connected Google Workspace account (Gmail, Google Calendar, and Google
          Sheets) and/or Microsoft account (Outlook Mail, Outlook Calendar, and Excel on OneDrive)
          with assistance from Google&apos;s Gemini API.
        </p>

        <h2>2. Your Responsibilities</h2>
        <ul>
          <li>
            You are responsible for reviewing workflows in Dry Run / Preview mode and confirming
            actions before running them live against your connected Google or Microsoft account.
          </li>
          <li>
            AI-generated drafts, summaries, classifications, and schedules may occasionally contain
            mistakes. Review important emails and events before relying on or sending them.
          </li>
          <li>
            You may not use BrainDump for spam, phishing, harassment, bulk unsolicited outreach, or
            any unlawful activity, and you must comply with Google&apos;s and Microsoft&apos;s terms
            and policies.
          </li>
        </ul>

        <h2>3. Connected Accounts</h2>
        <p>
          You grant BrainDump permission to access your Google and/or Microsoft data solely to
          perform actions you request, as described in our <Link href="/privacy">Privacy Policy</Link>.
          You may disconnect a linked account in Preferences or revoke access at any time through
          your Google or Microsoft account settings.
        </p>

        <h2>4. Availability &amp; Disclaimers</h2>
        <p>
          BrainDump is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo; without
          warranties of any kind. We do not guarantee uninterrupted execution, especially for
          third-party APIs (Google Workspace, Gemini, or hosting providers).
        </p>

        <h2>5. Limitation of Liability</h2>
        <p>
          To the maximum extent permitted by law, BrainDump and its operator shall not be liable
          for any indirect, incidental, or consequential damages, including lost emails, missed
          meetings, or unintended actions resulting from workflows you approved or ran.
        </p>

        <h2>6. Termination &amp; Changes</h2>
        <p>
          You may stop using BrainDump at any time. We may update these Terms or modify or
          discontinue features with reasonable notice on this page.
        </p>

        <h2>7. Contact</h2>
        <p>
          Questions about these Terms? Contact{" "}
          <a href="mailto:digmark9@gmail.com">digmark9@gmail.com</a>.
        </p>
      </article>
    </main>
  );
}
