import type { ReactElement, ReactNode } from 'react';
import { GraduationCap } from 'lucide-react';
import { Link } from 'react-router-dom';

/**
 * One section of the privacy policy: a heading plus its paragraphs.
 * Kept in this file because the policy is static content with no
 * behaviour of its own.
 */
function PolicySection({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-lg font-bold tracking-tight">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

/**
 * Public privacy policy — no sign-in required. Meta and
 * TikTok require a reachable privacy policy URL when an app is created
 * and reviewed, so this page is a top-level public route (/privacy)
 * outside the protected app shell. It states plainly what DF Learn
 * collects, why, and what the Social Publisher does with platform
 * access tokens.
 */
export function PrivacyPage(): ReactElement {
  return (
    <div className="flex min-h-screen flex-col items-center bg-background px-4 py-10">
      <div className="w-full max-w-2xl space-y-8">
        <div className="text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-lg bg-brand-600 text-white">
            <GraduationCap className="size-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight">DF Learn</h1>
          <p className="mt-1 text-sm text-muted-foreground">Privacy Policy</p>
          <p className="mt-1 text-xs text-muted-foreground">Effective 1 December 2026</p>
        </div>

        <div className="space-y-6">
          <PolicySection title="What DF Learn is">
            <p>
              DF Learn is an online learning platform where students enroll in courses, watch
              lessons, take quizzes and earn certificates. This policy explains what personal
              information we collect, how we use it, and the choices you have. If you have
              questions about this policy, contact us at danishfarooqraja2006@gmail.com.
            </p>
          </PolicySection>

          <PolicySection title="Information we collect">
            <p>
              When you create an account we collect your name and email address. Your password
              is stored only as a one-way hash — we never store or see your plain-text password.
              As you use the platform we also store your learning activity: course enrollments,
              lesson progress, quiz attempts and scores, certificates earned, notes, bookmarks,
              forum posts and replies, points and badges. If you upload a profile picture, a
              course image or an image for a social post, that image is stored so the platform
              can display it.
            </p>
          </PolicySection>

          <PolicySection title="How we use your information">
            <p>
              We use your information to run the platform: to sign you in, to show your courses
              and progress, to grade quizzes, to issue and verify certificates, and to send
              account emails such as email verification and password resets. We also use it to
              improve courses — for example, to see which lessons students find difficult. We
              do not sell your personal information to anyone.
            </p>
          </PolicySection>

          <PolicySection title="AI features">
            <p>
              The AI Assistant and the Social Publisher caption generator send the text you
              provide to Google&apos;s Gemini API so it can generate a reply or a caption. We
              never send your password, your email address or any payment details to the AI
              provider. AI features are optional: if the AI service is not configured, those
              features are unavailable instead of inventing an answer.
            </p>
          </PolicySection>

          <PolicySection title="Social Publisher">
            <p>
              The Social Publisher lets a DF Learn administrator publish a course post to
              Instagram, Facebook or TikTok. A post is published only when an
              administrator chooses an image, reviews the caption and clicks Publish — nothing
              is posted automatically. Anything published becomes public on the chosen
              platform under the connected account, exactly as the administrator previewed it.
            </p>
            <p>
              To publish, an administrator connects their own social account through that
              platform&apos;s sign-in (TikTok Login Kit or Facebook Login). When they do, the platform shares only the profile information needed
              to identify the account: the profile name, the profile picture, and the
              platform user ID. We also receive the permissions the administrator grants for
              posting (for example, managing a Facebook Page and publishing to a linked
              Instagram Business account, or uploading to TikTok). We never receive the
              administrator&apos;s social account password.
            </p>
            <p>
              The access tokens for connected accounts are stored encrypted in our database
              (AES-256-GCM) and are used only to publish posts the administrator chooses, and
              to refresh an expiring token. Tokens are never shown inside the app, never put
              in a page or email, and never shared with any other party. An administrator can
              disconnect a connected account at any time from the Social Publisher page —
              disconnecting deletes the stored tokens and, where the platform supports it,
              revokes the authorisation there as well. To ask for all of a connected
              account&apos;s stored data to be deleted, email danishfarooqraja2006@gmail.com.
            </p>
          </PolicySection>

          <PolicySection title="Cookies and local storage">
            <p>
              Sign-in uses secure httpOnly cookies that hold your session, plus a CSRF token
              that protects forms from cross-site requests. Your language choice (English or
              Urdu) is stored in your browser&apos;s local storage. We do not use advertising
              cookies and we do not track you across other websites.
            </p>
          </PolicySection>

          <PolicySection title="Sharing with service providers">
            <p>
              Your data is stored and processed only by the services needed to run DF Learn:
              our database host (MongoDB Atlas), email delivery (Gmail SMTP) for verification
              and password-reset messages, Google Gemini for AI features, and the social
              platforms above — only when an administrator publishes a post. We do not share
              your data with advertisers or data brokers.
            </p>
          </PolicySection>

          <PolicySection title="Your rights and data deletion">
            <p>
              You can ask for a copy of your data, ask us to correct it, or ask us to delete
              your account and its learning records by emailing
              danishfarooqraja2006@gmail.com. Certificates that have already been issued may
              be kept for verification purposes after an account is deleted. If you signed in
              with Google, you can also revoke DF Learn&apos;s access from your Google account
              settings at any time. If you connected a social account for the Social Publisher,
              disconnecting it in the app deletes its stored tokens; you can also ask us by
              email to delete all of that connected account&apos;s stored data, and you can
              revoke DF Learn&apos;s access from the social platform&apos;s own settings at any
              time.
            </p>
          </PolicySection>

          <PolicySection title="Children">
            <p>
              DF Learn is intended for learners aged 18 and over. If you are under 18, please
              use DF Learn only with a parent or guardian&apos;s permission.
            </p>
          </PolicySection>

          <PolicySection title="Changes to this policy">
            <p>
              We may update this policy when DF Learn adds features or changes how it handles
              data. When we do, we will update the effective date at the top of this page.
            </p>
          </PolicySection>
        </div>

        <p className="text-center text-sm">
          <Link to="/auth/sign-in" className="font-medium text-brand-600 underline-offset-4 hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
