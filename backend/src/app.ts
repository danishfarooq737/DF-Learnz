import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler } from './middleware/errorHandler';
import { notFound } from './middleware/notFound';
import { requestId } from './middleware/requestId';
import { adminRoutes } from './modules/admin/admin.routes';
import { adminAnalyticsRoutes, instructorAnalyticsRoutes } from './modules/analytics/analytics.routes';
import { authRoutes } from './modules/auth/auth.routes';
import { adminBundleRoutes, bundleRoutes } from './modules/bundles/bundle.routes';
import { adminCategoryRoutes, categoryRoutes } from './modules/categories/category.routes';
import { certificateRoutes } from './modules/certificates/certificate.routes';
import { adminCouponRoutes, couponRoutes } from './modules/coupons/coupon.routes';
import { adminCourseRoutes, courseRoutes } from './modules/courses/course.routes';
import { curriculumRoutes, sectionLessonRoutes } from './modules/curriculum/curriculum.routes';
import { enrollmentCourseRoutes, myEnrollmentRoutes } from './modules/enrollments/enrollment.routes';
import { forumRoutes } from './modules/forum/forum.routes';
import { gamificationRoutes } from './modules/gamification/gamification.routes';
import { healthRoutes } from './modules/health/health.routes';
import { notificationRoutes } from './modules/notifications/notification.routes';
import { notesRoutes } from './modules/notes/notes.routes';
import { adminReportRoutes } from './modules/reports/report.routes';
import { socialPublisherRoutes } from './modules/social-publisher/socialPublisher.routes';
import { socialAccountRoutes } from './modules/social-publisher/socialAccount.routes';
import { adminAiRoutes, aiCourseRoutes, aiRoutes } from './modules/ai/ai.routes';
import {
  attemptRoutes,
  questionRoutes,
  quizCourseRoutes,
  quizRoutes,
} from './modules/quizzes/quiz.routes';

/**
 * Builds the Express application. Exported as a factory (instead of a
 * singleton) so tests can create a fresh app without starting a server.
 * Middleware order is deliberate: security headers → CORS → body parsing →
 * request context → routes → 404 → central error handler.
 */
export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());
  app.use(requestId);

  app.use((request, _response, next) => {
    request.log.info({ method: request.method, url: request.originalUrl }, 'Incoming request');
    next();
  });

  app.use('/api/v1', healthRoutes);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/courses', courseRoutes);
  app.use('/api/v1/courses', curriculumRoutes);
  app.use('/api/v1/courses', enrollmentCourseRoutes);
  app.use('/api/v1/courses', quizCourseRoutes);
  app.use('/api/v1/courses', aiCourseRoutes);
  app.use('/api/v1/courses', forumRoutes);
  app.use('/api/v1', sectionLessonRoutes);
  app.use('/api/v1', notesRoutes);
  app.use('/api/v1/gamification', gamificationRoutes);
  app.use('/api/v1/bundles', bundleRoutes);
  app.use('/api/v1/coupons', couponRoutes);
  app.use('/api/v1/quizzes', quizRoutes);
  app.use('/api/v1/questions', questionRoutes);
  app.use('/api/v1/attempts', attemptRoutes);
  app.use('/api/v1/enrollments', myEnrollmentRoutes);
  app.use('/api/v1/certificates', certificateRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/categories', categoryRoutes);
  app.use('/api/v1/ai', aiRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/admin/ai', adminAiRoutes);
  app.use('/api/v1/admin/analytics', adminAnalyticsRoutes);
  app.use('/api/v1/admin/courses', adminCourseRoutes);
  app.use('/api/v1/admin/categories', adminCategoryRoutes);
  app.use('/api/v1/admin/bundles', adminBundleRoutes);
  app.use('/api/v1/admin/coupons', adminCouponRoutes);
  app.use('/api/v1/admin/reports', adminReportRoutes);
  app.use('/api/v1/admin/social-publisher', socialPublisherRoutes);
  app.use('/api/v1/social/accounts', socialAccountRoutes);
  app.use('/api/v1/instructor/analytics', instructorAnalyticsRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
