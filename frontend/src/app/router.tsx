import { lazy, Suspense, type ComponentType, type ReactElement } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import { AppLayout } from '@/layouts/AppLayout';
import { AuthLayout } from '@/layouts/AuthLayout';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { DashboardPage } from '@/pages/DashboardPage';
import { RouteErrorPage } from '@/pages/RouteErrorPage';

/**
 * Lazily loads a page's NAMED export. Pages export named components
 * (no default exports), and React.lazy only accepts a module with a
 * default export — this helper adapts the two. The cast is safe: every
 * export name passed here is a page component (modules may also export
 * constants, which is why the module type is a plain record).
 */
function lazyNamed(
  importModule: () => Promise<Record<string, unknown>>,
  exportName: string,
): React.LazyExoticComponent<ComponentType<Record<string, never>>> {
  return lazy(() =>
    importModule().then((module) => ({
      default: module[exportName] as ComponentType<Record<string, never>>,
    })),
  );
}

/**
 * Sprint 9 — route-level code splitting. Every page except the dashboard
 * (the landing page, kept eager so first paint stays fast) loads through
 * React.lazy, so the production build ships one small entry chunk plus
 * one chunk per route instead of a single 1.28 MB bundle. The fallback
 * is an accessible loading state (aria-busy) shown while a chunk loads.
 */
const AdminAuditLogsPage = lazyNamed(() => import('@/pages/AdminAuditLogsPage'), 'AdminAuditLogsPage');
const AdminBundlesPage = lazyNamed(() => import('@/pages/AdminBundlesPage'), 'AdminBundlesPage');
const AdminCategoriesPage = lazyNamed(() => import('@/pages/AdminCategoriesPage'), 'AdminCategoriesPage');
const AdminCouponsPage = lazyNamed(() => import('@/pages/AdminCouponsPage'), 'AdminCouponsPage');
const AdminCoursesPage = lazyNamed(() => import('@/pages/AdminCoursesPage'), 'AdminCoursesPage');
const AdminDashboardPage = lazyNamed(() => import('@/pages/AdminDashboardPage'), 'AdminDashboardPage');
const AdminReportsPage = lazyNamed(() => import('@/pages/AdminReportsPage'), 'AdminReportsPage');
const AdminUsersPage = lazyNamed(() => import('@/pages/AdminUsersPage'), 'AdminUsersPage');
const AssistantChatPage = lazyNamed(() => import('@/pages/AssistantChatPage'), 'AssistantChatPage');
const CertificatesPage = lazyNamed(() => import('@/pages/CertificatesPage'), 'CertificatesPage');
const CertificateVerifyPage = lazyNamed(() => import('@/pages/CertificateVerifyPage'), 'CertificateVerifyPage');
const CourseDetailPage = lazyNamed(() => import('@/pages/CourseDetailPage'), 'CourseDetailPage');
const CourseFormPage = lazyNamed(() => import('@/pages/CourseFormPage'), 'CourseFormPage');
const CoursesPage = lazyNamed(() => import('@/pages/CoursesPage'), 'CoursesPage');
const CurriculumBuilderPage = lazyNamed(() => import('@/pages/CurriculumBuilderPage'), 'CurriculumBuilderPage');
const ForumPage = lazyNamed(() => import('@/pages/ForumPage'), 'ForumPage');
const GamificationPage = lazyNamed(() => import('@/pages/GamificationPage'), 'GamificationPage');
const InstructorAnalyticsPage = lazyNamed(() => import('@/pages/InstructorAnalyticsPage'), 'InstructorAnalyticsPage');
const InstructorCourseAnalyticsPage = lazyNamed(
  () => import('@/pages/InstructorCourseAnalyticsPage'),
  'InstructorCourseAnalyticsPage',
);
const LessonPlayerPage = lazyNamed(() => import('@/pages/LessonPlayerPage'), 'LessonPlayerPage');
const MyBundlesPage = lazyNamed(() => import('@/pages/MyBundlesPage'), 'MyBundlesPage');
const MyCoursesPage = lazyNamed(() => import('@/pages/MyCoursesPage'), 'MyCoursesPage');
const MyLearningPage = lazyNamed(() => import('@/pages/MyLearningPage'), 'MyLearningPage');
const MyNotesPage = lazyNamed(() => import('@/pages/NotesPage'), 'NotesPage');
const NotFoundPage = lazyNamed(() => import('@/pages/NotFoundPage'), 'NotFoundPage');
const ProfilePage = lazyNamed(() => import('@/pages/ProfilePage'), 'ProfilePage');
const PrivacyPage = lazyNamed(() => import('@/pages/PrivacyPage'), 'PrivacyPage');
const TermsPage = lazyNamed(() => import('@/pages/TermsPage'), 'TermsPage');
const QuizAttemptPage = lazyNamed(() => import('@/pages/QuizAttemptPage'), 'QuizAttemptPage');
const QuizAttemptsPage = lazyNamed(() => import('@/pages/QuizAttemptsPage'), 'QuizAttemptsPage');
const QuizBuilderPage = lazyNamed(() => import('@/pages/QuizBuilderPage'), 'QuizBuilderPage');
const QuizReviewPage = lazyNamed(() => import('@/pages/QuizReviewPage'), 'QuizReviewPage');
const QuizzesPage = lazyNamed(() => import('@/pages/QuizzesPage'), 'QuizzesPage');
const SocialPublisherPage = lazyNamed(() => import('@/pages/SocialPublisherPage'), 'SocialPublisherPage');
const ForgotPasswordPage = lazyNamed(() => import('@/pages/auth/ForgotPasswordPage'), 'ForgotPasswordPage');
const ResetPasswordPage = lazyNamed(() => import('@/pages/auth/ResetPasswordPage'), 'ResetPasswordPage');
const SignInPage = lazyNamed(() => import('@/pages/auth/SignInPage'), 'SignInPage');
const SignUpPage = lazyNamed(() => import('@/pages/auth/SignUpPage'), 'SignUpPage');
const VerifyEmailPage = lazyNamed(() => import('@/pages/auth/VerifyEmailPage'), 'VerifyEmailPage');

function RouteLoadingFallback(): ReactElement {
  return (
    <div
      className="flex min-h-[50vh] items-center justify-center p-6"
      role="status"
      aria-busy="true"
      aria-label="Loading page"
    >
      <p className="text-sm text-muted-foreground">Loading…</p>
    </div>
  );
}

/** Wraps a lazily loaded page in the shared loading fallback. */
function lazyPage(page: ReactElement): ReactElement {
  return <Suspense fallback={<RouteLoadingFallback />}>{page}</Suspense>;
}

/**
 * Sprint 9 routes. Auth pages are public and use the centered AuthLayout;
 * the certificate verification page is public too (anyone with the link
 * can check a certificate). The whole app shell is protected —
 * unauthenticated users are redirected to sign-in. Instructor pages
 * require instructor/admin; admin pages require admin; student pages
 * (My Learning, Quizzes, Assistant) require student — they call
 * student-only endpoints (/enrollments/my, /attempts/my) that return
 * 403 for other roles. No route is registered before its page exists.
 */
export const router = createBrowserRouter([
  {
    path: '/auth',
    element: <AuthLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: 'sign-in', element: lazyPage(<SignInPage />) },
      { path: 'sign-up', element: lazyPage(<SignUpPage />) },
      { path: 'forgot-password', element: lazyPage(<ForgotPasswordPage />) },
      { path: 'reset-password', element: lazyPage(<ResetPasswordPage />) },
      { path: 'verify-email', element: lazyPage(<VerifyEmailPage />) },
    ],
  },
  {
    path: 'certificates/verify/:certificateId',
    element: lazyPage(<CertificateVerifyPage />),
    errorElement: <RouteErrorPage />,
  },
  {
    path: 'privacy',
    element: lazyPage(<PrivacyPage />),
    errorElement: <RouteErrorPage />,
  },
  {
    path: 'terms',
    element: lazyPage(<TermsPage />),
    errorElement: <RouteErrorPage />,
  },
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'courses', element: lazyPage(<CoursesPage />) },
      { path: 'courses/:courseId', element: lazyPage(<CourseDetailPage />) },
      { path: 'courses/:courseId/learn', element: lazyPage(<LessonPlayerPage />) },
      {
        path: 'courses/:courseId/learn/:lessonId',
        element: lazyPage(<LessonPlayerPage />),
      },
      { path: 'courses/:courseId/forum', element: lazyPage(<ForumPage />) },
      { path: 'achievements', element: lazyPage(<GamificationPage />) },
      {
        path: 'my-courses',
        element: (
          <ProtectedRoute roles={['instructor', 'admin']}>
            {lazyPage(<MyCoursesPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'my-courses/new',
        element: (
          <ProtectedRoute roles={['instructor', 'admin']}>
            {lazyPage(<CourseFormPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'my-courses/:courseId/edit',
        element: (
          <ProtectedRoute roles={['instructor', 'admin']}>
            {lazyPage(<CourseFormPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'my-courses/:courseId/curriculum',
        element: (
          <ProtectedRoute roles={['instructor', 'admin']}>
            {lazyPage(<CurriculumBuilderPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'my-courses/:courseId/quizzes',
        element: (
          <ProtectedRoute roles={['instructor', 'admin']}>
            {lazyPage(<QuizBuilderPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'my-courses/:courseId/quizzes/:quizId/attempts',
        element: (
          <ProtectedRoute roles={['instructor', 'admin']}>
            {lazyPage(<QuizAttemptsPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'courses/:courseId/quizzes/:quizId/attempt',
        element: lazyPage(<QuizAttemptPage />),
      },
      { path: 'attempts/:attemptId', element: lazyPage(<QuizReviewPage />) },
      {
        path: 'admin/dashboard',
        element: (
          <ProtectedRoute roles={['admin']}>{lazyPage(<AdminDashboardPage />)}</ProtectedRoute>
        ),
      },
      {
        path: 'admin/users',
        element: (
          <ProtectedRoute roles={['admin']}>{lazyPage(<AdminUsersPage />)}</ProtectedRoute>
        ),
      },
      {
        path: 'admin/audit-logs',
        element: (
          <ProtectedRoute roles={['admin']}>{lazyPage(<AdminAuditLogsPage />)}</ProtectedRoute>
        ),
      },
      {
        path: 'admin/courses',
        element: (
          <ProtectedRoute roles={['admin']}>{lazyPage(<AdminCoursesPage />)}</ProtectedRoute>
        ),
      },
      {
        path: 'admin/categories',
        element: (
          <ProtectedRoute roles={['admin']}>{lazyPage(<AdminCategoriesPage />)}</ProtectedRoute>
        ),
      },
      {
        path: 'admin/bundles',
        element: (
          <ProtectedRoute roles={['admin']}>{lazyPage(<AdminBundlesPage />)}</ProtectedRoute>
        ),
      },
      {
        path: 'admin/coupons',
        element: (
          <ProtectedRoute roles={['admin']}>{lazyPage(<AdminCouponsPage />)}</ProtectedRoute>
        ),
      },
      {
        path: 'admin/reports',
        element: (
          <ProtectedRoute roles={['admin']}>{lazyPage(<AdminReportsPage />)}</ProtectedRoute>
        ),
      },
      {
        path: 'admin/social-publisher',
        element: (
          <ProtectedRoute roles={['admin']}>{lazyPage(<SocialPublisherPage />)}</ProtectedRoute>
        ),
      },
      {
        path: 'instructor/analytics',
        element: (
          <ProtectedRoute roles={['instructor', 'admin']}>
            {lazyPage(<InstructorAnalyticsPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'instructor/analytics/courses/:courseId',
        element: (
          <ProtectedRoute roles={['instructor', 'admin']}>
            {lazyPage(<InstructorCourseAnalyticsPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'my-learning',
        element: (
          <ProtectedRoute roles={['student']}>
            {lazyPage(<MyLearningPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'quizzes',
        element: (
          <ProtectedRoute roles={['student']}>
            {lazyPage(<QuizzesPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'assistant',
        element: (
          <ProtectedRoute roles={['student']}>
            {lazyPage(<AssistantChatPage />)}
          </ProtectedRoute>
        ),
      },
      {
        path: 'my-notes',
        element: (
          <ProtectedRoute roles={['student']}>{lazyPage(<MyNotesPage />)}</ProtectedRoute>
        ),
      },
      {
        path: 'my-bundles',
        element: (
          <ProtectedRoute roles={['student']}>{lazyPage(<MyBundlesPage />)}</ProtectedRoute>
        ),
      },
      { path: 'certificates', element: lazyPage(<CertificatesPage />) },
      { path: 'profile', element: lazyPage(<ProfilePage />) },
      { path: '*', element: lazyPage(<NotFoundPage />) },
    ],
  },
]);
