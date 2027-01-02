import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy — BrainDump",
  description:
    "How BrainDump accesses, uses, stores, protects, and deletes Google Workspace user data.",
};

export default function PrivacyPolicyPage() {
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
        <h1>Privacy Policy</h1>
        <p className="legal-meta">
          Effective date: January 2, 2027 · App URL:{" "}
          <a href="https://braindump-3mew.vercel.app">https://braindump-3mew.vercel.app</a>
        </p>

        <p>
          BrainDump (&ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;the Service&rdquo;) is a
          plain-English productivity and workflow assistant for Google Workspace and Microsoft 365
          / Outlook. This Privacy Policy explains what information we collect, how we use and
          protect Google and Microsoft user data, and how you can control or delete your data.
        </p>

        <h2>1. Information We Collect</h2>
        <p>
          When you sign in or connect Google or Microsoft, BrainDump requests only the permissions
          required to run the tasks and automations you explicitly ask for:
        </p>
        <ul>
          <li>
            <strong>Account identity (<code>openid</code>, <code>email</code>, <code>profile</code>):</strong>{" "}
            Your name, email address, account ID, and profile image to authenticate you, display
            your account, and auto-fill your own email when you ask BrainDump to &ldquo;email me&rdquo;.
          </li>
          <li>
            <strong>Gmail (<code>https://www.googleapis.com/auth/gmail.modify</code>):</strong>{" "}
            Used only when you run a task, scheduled automation, or Interactive Inbox action to
            search, read, summarize, classify, draft threaded replies, send or forward messages,
            archive, move to recoverable Trash, star, mark read/unread, or create/apply labels.
            BrainDump does not permanently delete emails.
          </li>
          <li>
            <strong>Google Calendar (<code>https://www.googleapis.com/auth/calendar</code>):</strong>{" "}
            Used to list events, find free meeting slots, and create, update, or delete events
            you request.
          </li>
          <li>
            <strong>Google Sheets (<code>https://www.googleapis.com/auth/spreadsheets</code>):</strong>{" "}
            Used to create spreadsheets, list tabs, read rows/cells, and append or update values
            as part of workflows you explicitly run.
          </li>
          <li>
            <strong>Microsoft 365 / Outlook (<code>User.Read</code>, <code>Mail.ReadWrite</code>, <code>Mail.Send</code>, <code>Calendars.ReadWrite</code>, <code>Files.ReadWrite</code>, <code>offline_access</code>):</strong>{" "}
            When you connect a Microsoft account, these Microsoft Graph permissions are used solely
            to perform the same user-requested actions across Outlook Mail, Outlook Calendar, and
            Excel workbooks on OneDrive. Encrypted refresh tokens keep your linked account connected
            and power scheduled automations you enable.
          </li>
          <li>
            <strong>Preferences &amp; Workflow Data:</strong> Your chosen mode (Personal or Work),
            optional work focus description, reply tone, sign-off, timezone, custom instructions,
            and saved tasks/automations.
          </li>
        </ul>

        <h2>2. How We Use Google User Data</h2>
        <ul>
          <li>To authenticate your account and keep your session active.</li>
          <li>
            To generate and execute workflows you explicitly configure, including previewing steps
            in Dry Run mode using sample data before making real changes.
          </li>
          <li>
            To summarize, classify, extract action items or structured fields, translate, and draft
            replies using Google&apos;s Gemini API solely to fulfill your request.
          </li>
          <li>
            To run recurring automations you explicitly enable and have not paused.
          </li>
          <li>
            To personalize your own experience (for example, remembering your preferred tone or
            frequent sender/category actions in your personal preferences).
          </li>
        </ul>

        <h2>3. Google API Services User Data Policy &amp; Limited Use</h2>
        <p>
          BrainDump&apos;s use and transfer to any other app of information received from Google APIs
          will adhere to the{" "}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. Specifically:
        </p>
        <ul>
          <li>We do <strong>not</strong> sell, rent, or trade your Google user data.</li>
          <li>We do <strong>not</strong> use Google user data to serve advertisements.</li>
          <li>
            We do <strong>not</strong> use your Gmail, Calendar, or Sheets content to train
            general-purpose AI or machine-learning models.
          </li>
          <li>
            We do <strong>not</strong> allow humans to read your Google Workspace content except
            with your explicit consent for debugging/support, for security compliance, or as
            required by law.
          </li>
        </ul>

        <h2>4. Data Sharing &amp; Third-Party Processors</h2>
        <p>
          We share the minimum necessary data only with infrastructure providers required to
          operate the Service:
        </p>
        <ul>
          <li>
            <strong>Vercel:</strong> Hosting and serverless execution of BrainDump&apos;s web app
            and API routes.
          </li>
          <li>
            <strong>Google Gemini API:</strong> Processing the email snippets, prompts, or text
            needed to generate summaries, classifications, structured extractions, and draft
            replies requested by you.
          </li>
          <li>
            <strong>PostgreSQL database (when enabled):</strong> Persisting your account record,
            preferences, saved automations, run metadata, and sanitized feedback signals.
          </li>
        </ul>

        <h2>5. Data Storage &amp; Security</h2>
        <ul>
          <li>All traffic is encrypted in transit using HTTPS/TLS.</li>
          <li>
            When background scheduling is enabled with a database, Google OAuth refresh tokens are
            encrypted at rest using authenticated AES-256-GCM encryption before storage.
          </li>
          <li>
            When no database is attached, session tokens stay in encrypted HTTP-only cookies and
            your preferences/library are stored locally in your browser&apos;s{" "}
            <code>localStorage</code>.
          </li>
          <li>
            Feedback and capability-gap records are sanitized to strip email addresses, URLs, phone
            numbers, and long identifiers. Raw email bodies are never stored in feedback or shared
            learning examples.
          </li>
        </ul>

        <h2>6. Data Retention</h2>
        <p>
          Email, Calendar, and Sheets content fetched during a task or Interactive Inbox scan is
          processed in memory to complete your request and is not permanently archived by
          BrainDump. Saved automations, preferences, and encrypted refresh tokens are retained
          only until you delete them, reset your memory, or revoke BrainDump&apos;s access.
        </p>

        <h2>7. Your Controls, Deletion &amp; Revocation</h2>
        <ul>
          <li>
            <strong>Delete automations or habits:</strong> Delete any saved task/automation from
            the Library tab, forget any individual learned habit in Preferences, or click{" "}
            <strong>Reset memory</strong> to clear all stored preferences and counters.
          </li>
          <li>
            <strong>Revoke Google access:</strong> Disconnect BrainDump anytime from your{" "}
            <a
              href="https://myaccount.google.com/permissions"
              target="_blank"
              rel="noreferrer"
            >
              Google Account Third-Party Access settings
            </a>
            .
          </li>
          <li>
            <strong>Account data deletion requests:</strong> Email{" "}
            <a href="mailto:digmark9@gmail.com">digmark9@gmail.com</a> from your Google account
            email with the subject &ldquo;Delete BrainDump Data&rdquo;, and we will permanently
            remove your stored account, preferences, automations, and tokens within 7 days.
          </li>
        </ul>

        <h2>8. Children&apos;s Privacy</h2>
        <p>
          BrainDump is not intended for children under 13, and we do not knowingly collect personal
          information from children under 13.
        </p>

        <h2>9. Changes to This Policy</h2>
        <p>
          We may update this Privacy Policy as BrainDump evolves. Any material changes will be
          posted on this page with an updated effective date.
        </p>

        <h2>10. Contact Us</h2>
        <p>
          If you have any questions about this Privacy Policy or how BrainDump handles your data,
          contact us at <a href="mailto:digmark9@gmail.com">digmark9@gmail.com</a>.
        </p>
      </article>
    </main>
  );
}
