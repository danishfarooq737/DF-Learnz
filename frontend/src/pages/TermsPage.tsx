import type { ReactElement, ReactNode } from 'react';
import { GraduationCap } from 'lucide-react';
import { Link } from 'react-router-dom';

/**
 * One section of the terms of service: a heading plus its paragraphs.
 * Kept in this file because the terms are static content with no
 * behaviour of their own — same layout as the privacy policy page.
 */
function TermsSection({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-lg font-bold tracking-tight">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

/**
 * Public terms of service — no sign-in required. Meta and
 * TikTok require a reachable terms URL when an app is created and
 * reviewed, so this page is a top-level public route (/terms) outside
 * the protected app shell, next to the privacy policy.
 */
export function TermsPage(): ReactElement {
  return (
    <div className="flex min-h-screen flex-col items-center bg-background px-4 py-10">
      <div className="w-full max-w-2xl space-y-8">
        <div className="text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-lg bg-brand-600 text-white">
            <GraduationCap className="size-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight">DF Learn</h1>
          <p className="mt-1 text-sm text-muted-foreground">Terms of Service</p>
          <p className="mt-1 text-xs text-muted-foreground">Effective 1 December 2026</p>
        </div>

        <div className="space-y-6">
          <TermsSection title="The service">
            <p>
              DF Learn is an online learning platform operated from Islamabad, Pakistan. Students
              enroll in courses, watch lessons, take quizzes and earn certificates. Instructors
              create courses, and administrators manage the platform, including a Social
              Publisher that posts course content to connected social media accounts. By
              creating an account or using DF Learn, you agree to these terms. If you have
              questions about them, contact us at danishfarooqraja2006@gmail.com.
            </p>
          </TermsSection>

          <TermsSection title="Your account">
            <p>
              You must provide accurate information when you create an account, keep your
              password private, and not share your account with anyone else. You are
              responsible for everything done through your account. You must be at least 18
              years old, or use DF Learn with a parent or guardian&apos;s permission. We may
              suspend or delete an account that breaks these terms, misuses the platform, or
              remains inactive for a long period.
            </p>
          </TermsSection>

          <TermsSection title="Acceptable use">
            <p>
              You agree to use DF Learn lawfully and respectfully: do not upload content that
              is illegal, misleading, hateful or harassing; do not try to access accounts,
              courses or data that are not yours; do not copy, resell or scrape course
              content; and do not interfere with the platform, its servers or other users.
              Instructors must only publish courses they have the right to teach, and must
              not post content that infringes anyone else&apos;s rights.
            </p>
          </TermsSection>

          <TermsSection title="Content you publish through connected accounts">
            <p>
              The Social Publisher lets an administrator connect their own TikTok, Facebook
              or Instagram account and publish a course post to it. The administrator
              chooses the image, reviews the caption and clicks Publish — nothing is posted
              automatically. The administrator is responsible for everything they publish
              through a connected account: the post must be lawful, must not infringe
              copyright or anyone else&apos;s rights, and must follow the rules of the platform
              it is published to. DF Learn does not review posts before they are published and
              is not responsible for what an administrator chooses to post.
            </p>
          </TermsSection>

          <TermsSection title="Intellectual property">
            <p>
              Course content on DF Learn belongs to its creator (the instructor or DF Learn)
              and is provided for your personal learning only — do not copy, redistribute or
              sell it. Content you upload yourself (for example, your profile picture, notes
              or forum posts) remains yours, and you give DF Learn permission to display it
              inside the platform so the features you use can work. DF Learn&apos;s name, logo
              and design belong to DF Learn.
            </p>
          </TermsSection>

          <TermsSection title="Certificates">
            <p>
              Certificates are issued when you complete a course under its stated
              requirements. A certificate confirms completion of that course on DF Learn; it
              is not a degree, a licence or a guarantee of employment. Certificates can be
              verified through the public verification link, and we may revoke a certificate
              that was earned by cheating or other misuse.
            </p>
          </TermsSection>

          <TermsSection title="Availability and limitation of liability">
            <p>
              DF Learn is provided &quot;as is&quot;. We work to keep the platform available and
              accurate, but we do not guarantee uninterrupted access, error-free content, or
              that any particular course will remain available. To the maximum extent allowed
              by law, DF Learn is not liable for any indirect or consequential loss arising
              from your use of the platform, including loss of data or loss of access to
              published social posts.
            </p>
          </TermsSection>

          <TermsSection title="Termination">
            <p>
              You may stop using DF Learn at any time and may ask us to delete your account by
              emailing danishfarooqraja2006@gmail.com. We may suspend or terminate your access
              if you break these terms. Sections that should reasonably survive termination —
              including intellectual property, limitation of liability and governing law —
              continue to apply after termination.
            </p>
          </TermsSection>

          <TermsSection title="Changes to these terms">
            <p>
              We may update these terms when DF Learn adds features or changes how it works.
              When we do, we will update the effective date at the top of this page. Continued
              use of DF Learn after an update means you accept the updated terms.
            </p>
          </TermsSection>

          <TermsSection title="Governing law">
            <p>
              These terms are governed by the laws of Pakistan. Any dispute arising from them
              or from your use of DF Learn will be settled in the courts of Islamabad,
              Pakistan.
            </p>
          </TermsSection>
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
