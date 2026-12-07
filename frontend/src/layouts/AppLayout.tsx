import { useState, type ReactElement } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { GraduationCap, LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { NAVIGATION_ITEMS } from '@/constants/navigation';
import { useAuth } from '@/features/auth/auth-context';
import { useTheme } from '@/hooks/use-theme';
import { useLanguage, type TranslationKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { LanguageToggle } from '@/components/LanguageToggle';
import { PageTransition } from '@/components/motion/PageTransition';
import { Button } from '@/components/ui/button';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { Separator } from '@/components/ui/separator';

const PAGE_TITLES: Record<string, TranslationKey> = {
  '/': 'nav.dashboard',
  '/courses': 'nav.courses',
  '/my-courses': 'nav.myCourses',
  '/my-learning': 'nav.myLearning',
  '/quizzes': 'nav.quizzes',
  '/assistant': 'nav.assistant',
  '/certificates': 'nav.certificates',
  '/admin/courses': 'nav.courseReview',
  '/admin/dashboard': 'nav.adminDashboard',
  '/admin/users': 'nav.users',
  '/admin/audit-logs': 'nav.auditLog',
  '/instructor/analytics': 'nav.courseAnalytics',
  '/admin/categories': 'nav.categories',
  '/admin/social-publisher': 'nav.socialPublisher',
  '/achievements': 'nav.achievements',
  '/my-notes': 'nav.myNotes',
  '/my-bundles': 'nav.myBundles',
  '/profile': 'nav.profile',
};

/** Navigation labels by route — the static labels in NAVIGATION_ITEMS stay English. */
const NAV_LABELS: Record<string, TranslationKey> = {
  '/': 'nav.dashboard',
  '/courses': 'nav.courses',
  '/my-courses': 'nav.myCourses',
  '/my-learning': 'nav.myLearning',
  '/quizzes': 'nav.quizzes',
  '/assistant': 'nav.assistant',
  '/certificates': 'nav.certificates',
  '/admin/courses': 'nav.courseReview',
  '/admin/dashboard': 'nav.adminDashboard',
  '/admin/users': 'nav.users',
  '/admin/audit-logs': 'nav.auditLog',
  '/admin/categories': 'nav.categories',
  '/instructor/analytics': 'nav.courseAnalytics',
  '/admin/social-publisher': 'nav.socialPublisher',
  '/achievements': 'nav.achievements',
  '/my-notes': 'nav.myNotes',
  '/my-bundles': 'nav.myBundles',
  '/profile': 'nav.profile',
};

/** Resolves the page title, matching dynamic routes by their base path. */
function pageTitleKeyForPath(pathname: string): TranslationKey {
  if (PAGE_TITLES[pathname] !== undefined) {
    return PAGE_TITLES[pathname];
  }
  if (pathname.startsWith('/courses/')) {
    return 'nav.course';
  }
  if (pathname.startsWith('/my-courses/')) {
    return 'nav.myCourses';
  }
  if (pathname.startsWith('/admin/')) {
    return 'nav.admin';
  }
  return 'nav.appName';
}

/** Initials for the header avatar, e.g. "Danish Farooq" -> "DF". */
function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const firstInitial = parts[0]?.charAt(0) ?? '';
  const secondInitial = parts.length > 1 ? (parts[1]?.charAt(0) ?? '') : '';
  return `${firstInitial}${secondInitial}`.toUpperCase();
}

/** Header user chip: avatar with initials, name, and a working logout button. */
function UserMenu(): ReactElement {
  const { user, logout } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const onLogout = async (): Promise<void> => {
    await logout();
    navigate('/auth/sign-in', { replace: true });
  };

  if (user === null) {
    return <div className="size-9 rounded-full bg-muted" aria-hidden="true" />;
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => navigate('/profile')}
        className="flex items-center gap-2 rounded-full py-1 pl-1 pr-2 transition-colors hover:bg-muted"
        aria-label={t('nav.openProfileFor', { name: user.name })}
      >
        {user.avatarUrl !== undefined && user.avatarUrl !== '' ? (
          <img src={user.avatarUrl} alt="" className="size-8 rounded-full object-cover" />
        ) : (
          <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
            {userInitials(user.name)}
          </span>
        )}
        <span className="hidden max-w-32 truncate text-sm font-medium sm:block">
          {user.name}
        </span>
      </button>
      <Button variant="ghost" size="icon" onClick={() => void onLogout()} aria-label={t('nav.logout')}>
        <LogOut className="size-5" aria-hidden="true" />
      </Button>
    </div>
  );
}

function Logo(): ReactElement {
  const { t } = useLanguage();
  return (
    <div className="flex items-center gap-2.5 px-2">
      <div className="flex size-9 items-center justify-center rounded-lg bg-brand-600 text-white">
        <GraduationCap className="size-5" aria-hidden="true" />
      </div>
      <div className="flex flex-col leading-none">
        <span className="font-display text-lg font-extrabold tracking-tight">{t('nav.appName')}</span>
        <span className="text-[11px] font-medium text-muted-foreground">{t('layout.tagline')}</span>
      </div>
    </div>
  );
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }): ReactElement {
  const { user } = useAuth();
  const { t } = useLanguage();
  const visibleItems = NAVIGATION_ITEMS.filter(
    (item) => item.roles === undefined || (user !== null && item.roles.includes(user.role)),
  );
  return (
    <nav aria-label="Primary" className="flex flex-col gap-1 px-3">
      {visibleItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-200',
              isActive
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )
          }
        >
          <item.icon className="size-4 shrink-0" aria-hidden="true" />
          {NAV_LABELS[item.to] !== undefined ? t(NAV_LABELS[item.to] as TranslationKey) : item.label}
        </NavLink>
      ))}
    </nav>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }): ReactElement {
  return (
    <div className="flex h-full flex-col gap-4 py-5">
      <Logo />
      <Separator />
      <SidebarNav onNavigate={onNavigate} />
      <div className="mt-auto px-5">
        <p className="text-xs text-muted-foreground">DF Learn v0.1.0 — Sprint 7</p>
      </div>
    </div>
  );
}

/**
 * Application shell: fixed sidebar on desktop, slide-over drawer on mobile,
 * header with the current page title and a working theme toggle.
 */
export function AppLayout(): ReactElement {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const { t } = useLanguage();
  const location = useLocation();
  const pageTitle = t(pageTitleKeyForPath(location.pathname));

  return (
    <div className="min-h-screen bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        {t('nav.skipToContent')}
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r bg-card lg:block">
        <SidebarContent />
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {drawerOpen ? (
          <motion.div
            key="mobile-drawer"
            className="fixed inset-0 z-40 lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <div
              className="absolute inset-0 bg-black/50"
              onClick={() => setDrawerOpen(false)}
              aria-hidden="true"
            />
            <motion.aside
              className="absolute inset-y-0 left-0 w-72 bg-card shadow-xl"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
            >
              <div className="flex justify-end px-3 pt-3">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setDrawerOpen(false)}
                  aria-label={t('nav.closeMenu')}
                >
                  <X className="size-5" aria-hidden="true" />
                </Button>
              </div>
              <SidebarContent onNavigate={() => setDrawerOpen(false)} />
            </motion.aside>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60 sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setDrawerOpen(true)}
            aria-label={t('nav.openMenu')}
          >
            <Menu className="size-5" aria-hidden="true" />
          </Button>
          <h1 className="font-display text-lg font-bold tracking-tight">{pageTitle}</h1>
          <div className="ml-auto flex items-center gap-2">
            <LanguageToggle />
            <NotificationBell />
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t('nav.switchToLight') : t('nav.switchToDark')}
            >
              {theme === 'dark' ? (
                <Sun className="size-5" aria-hidden="true" />
              ) : (
                <Moon className="size-5" aria-hidden="true" />
              )}
            </Button>
            <UserMenu />
          </div>
        </header>

        <main id="main-content" className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <PageTransition transitionKey={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>
    </div>
  );
}
