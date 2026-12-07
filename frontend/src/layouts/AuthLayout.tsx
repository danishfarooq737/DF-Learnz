import type { ReactElement } from 'react';
import { GraduationCap } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useLanguage } from '@/lib/i18n';
import { LanguageToggle } from '@/components/LanguageToggle';
import { Card, CardContent } from '@/components/ui/card';
import { PageTransition } from '@/components/motion/PageTransition';

/**
 * Centered layout for the public auth pages (sign in, sign up, password
 * recovery). No sidebar, no app chrome — just the brand and the form.
 */
export function AuthLayout(): ReactElement {
  const location = useLocation();
  const { t } = useLanguage();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10">
      <div className="absolute right-4 top-4">
        <LanguageToggle />
      </div>
      <div className="mb-6 flex items-center gap-2.5">
        <div className="flex size-10 items-center justify-center rounded-xl bg-brand-600 text-white">
          <GraduationCap className="size-6" aria-hidden="true" />
        </div>
        <div className="flex flex-col leading-none">
          <span className="font-display text-xl font-extrabold tracking-tight">{t('nav.appName')}</span>
          <span className="text-xs font-medium text-muted-foreground">{t('layout.tagline')}</span>
        </div>
      </div>

      <Card className="w-full max-w-md">
        <CardContent className="pt-6">
          <PageTransition transitionKey={location.pathname}>
            <Outlet />
          </PageTransition>
        </CardContent>
      </Card>

      <p className="mt-6 text-center text-xs text-muted-foreground">
        {t('layout.secureSignIn')}
      </p>
      <p className="mt-2 text-center text-xs text-muted-foreground">
        <Link to="/privacy" className="underline-offset-4 hover:underline">
          Privacy Policy
        </Link>
        {' · '}
        <Link to="/terms" className="underline-offset-4 hover:underline">
          Terms of Service
        </Link>
      </p>
    </div>
  );
}
