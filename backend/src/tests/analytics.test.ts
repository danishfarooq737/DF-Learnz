import { promises as fsPromises } from 'node:fs';
import { join } from 'node:path';
import { type MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { AuditLogModel } from '../modules/audit/auditLog.model';
import { CertificateModel } from '../modules/certificates/certificate.model';
import { CourseModel } from '../modules/courses/course.model';
import { CategoryModel } from '../modules/categories/category.model';
import { EnrollmentModel } from '../modules/enrollments/enrollment.model';
import { NotificationModel } from '../modules/notifications/notification.model';
import { QuizAttemptModel } from '../modules/quizzes/quizAttempt.model';
import { QuizModel } from '../modules/quizzes/quiz.model';
import { UserModel } from '../modules/users/user.model';
import { runSeed, SEED_PASSWORD } from '../scripts/seed';
import { resolveCertificateStorageDir } from '../services/certificates/certificateStorage';
import { startStandaloneTestMongo, stopTestMongo } from './testMongo';
import { bearer } from './helpers';

/**
 * Analytics integration tests against a real in-memory MongoDB
 * (standalone — no analytics flow needs a transaction), seeded with
 * the dev data set so every aggregate has exact expected numbers:
 * 14 users (1 admin, 3 instructors, 10 students), 8 courses (6
 * published, 2 draft), 12 enrollments (9 active, 3 completed),
 * 3 certificates, 4 quiz attempts (2 passed, 2 failed — percentages
 * 100, 33, 100, 67), no AI usage.
 */

const app = createApp();

let mongoServer: MongoMemoryServer;
let adminToken = '';
let bilalToken = '';
let saraToken = '';
let studentToken = '';
let reactCourseId = '';
let nodeCourseId = '';

/** Logs in as a seeded user (all seed accounts share the dev password). */
async function loginSeedUser(email: string): Promise<string> {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: SEED_PASSWORD });
  if (response.status !== 200) {
    throw new Error(`Seed login failed for ${email}: ${response.status}`);
  }
  return response.body.data.accessToken as string;
}

beforeAll(async () => {
  mongoServer = await startStandaloneTestMongo();
  await UserModel.ensureIndexes();
  await CategoryModel.ensureIndexes();
  await CourseModel.ensureIndexes();
  await EnrollmentModel.ensureIndexes();
  await CertificateModel.ensureIndexes();
  await NotificationModel.ensureIndexes();
  await QuizAttemptModel.ensureIndexes();
  await QuizModel.ensureIndexes();
  await AuditLogModel.ensureIndexes();
  const summary = await runSeed();
  expect(summary.alreadySeeded).toBe(false);

  adminToken = await loginSeedUser('admin@dflearn.dev');
  bilalToken = await loginSeedUser('bilal@dflearn.dev');
  saraToken = await loginSeedUser('sara@dflearn.dev');
  studentToken = await loginSeedUser('danish@dflearn.dev');

  const reactCourse = await CourseModel.findOne({ title: 'React for Beginners' }).exec();
  const nodeCourse = await CourseModel.findOne({ title: 'Node.js API Development' }).exec();
  reactCourseId = reactCourse?.id as string;
  nodeCourseId = nodeCourse?.id as string;
}, 300_000);

afterAll(async () => {
  const storageDir = resolveCertificateStorageDir();
  const certificates = await CertificateModel.find({}).exec();
  for (const certificate of certificates) {
    await fsPromises.rm(join(storageDir, certificate.pdfPath), { force: true });
  }
  await stopTestMongo(mongoServer);
});

describe('admin analytics overview', () => {
  it('reports exact seeded totals from real aggregations', async () => {
    const response = await request(app)
      .get('/api/v1/admin/analytics/overview')
      .set(bearer(adminToken));
    expect(response.status).toBe(200);
    const overview = response.body.data;
    expect(overview.users).toEqual({
      total: 14,
      byRole: { student: 10, instructor: 3, admin: 1 },
    });
    expect(overview.courses.total).toBe(8);
    expect(overview.courses.byStatus).toEqual({
      draft: 2,
      submitted: 0,
      approved: 0,
      published: 6,
      archived: 0,
    });
    expect(overview.enrollments).toEqual({
      total: 12,
      active: 9,
      completed: 3,
      withdrawn: 0,
    });
    expect(overview.certificates).toEqual({ total: 3 });
    expect(overview.quizAttempts).toEqual({
      total: 4,
      submitted: 4,
      passed: 2,
      passRate: 50,
      averagePercentage: 75,
    });
    expect(overview.aiUsage.totalRequests).toBe(0);
    expect(overview.aiUsage.totalTokensUsed).toBeNull();
    expect(overview.aiUsage.byFeature).toEqual([]);
  });

  it('forbids students and instructors, and requires authentication', async () => {
    const studentResponse = await request(app)
      .get('/api/v1/admin/analytics/overview')
      .set(bearer(studentToken));
    expect(studentResponse.status).toBe(403);
    const instructorResponse = await request(app)
      .get('/api/v1/admin/analytics/overview')
      .set(bearer(bilalToken));
    expect(instructorResponse.status).toBe(403);
    const anonymousResponse = await request(app).get('/api/v1/admin/analytics/overview');
    expect(anonymousResponse.status).toBe(401);
  });
});

describe('admin analytics trends', () => {
  it('returns 30 zero-filled days whose totals match the seed', async () => {
    const response = await request(app)
      .get('/api/v1/admin/analytics/trends?days=30')
      .set(bearer(adminToken));
    expect(response.status).toBe(200);
    const trends = response.body.data;
    expect(trends.days).toBe(30);
    expect(trends.series).toHaveLength(30);
    const sumField = (field: string): number =>
      trends.series.reduce(
        (total: number, day: Record<string, number>) => total + (day[field] ?? 0),
        0,
      );
    expect(sumField('newUsers')).toBe(14);
    expect(sumField('newEnrollments')).toBe(12);
    expect(sumField('completedEnrollments')).toBe(3);
    expect(sumField('certificatesIssued')).toBe(3);
    const zeroDays = trends.series.filter(
      (day: Record<string, number>) =>
        day.newUsers === 0 &&
        day.newEnrollments === 0 &&
        day.completedEnrollments === 0 &&
        day.certificatesIssued === 0,
    );
    expect(zeroDays.length).toBeGreaterThanOrEqual(28);
    for (const day of trends.series) {
      expect(typeof day.date).toBe('string');
      expect(day.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('honours the days window and validates its bounds', async () => {
    const sevenDays = await request(app)
      .get('/api/v1/admin/analytics/trends?days=7')
      .set(bearer(adminToken));
    expect(sevenDays.status).toBe(200);
    expect(sevenDays.body.data.series).toHaveLength(7);
    const oneDay = await request(app)
      .get('/api/v1/admin/analytics/trends?days=1')
      .set(bearer(adminToken));
    expect(oneDay.status).toBe(200);
    expect(oneDay.body.data.series).toHaveLength(1);
    expect(oneDay.body.data.series[0]?.newUsers).toBe(14);

    const zeroDays = await request(app)
      .get('/api/v1/admin/analytics/trends?days=0')
      .set(bearer(adminToken));
    expect(zeroDays.status).toBe(400);
    const tooManyDays = await request(app)
      .get('/api/v1/admin/analytics/trends?days=91')
      .set(bearer(adminToken));
    expect(tooManyDays.status).toBe(400);
  });

  it('forbids students from reading trends', async () => {
    const response = await request(app)
      .get('/api/v1/admin/analytics/trends')
      .set(bearer(studentToken));
    expect(response.status).toBe(403);
  });
});

describe('instructor analytics overview', () => {
  it('reports Bilal’s own courses with exact enrollment and quiz numbers', async () => {
    const response = await request(app)
      .get('/api/v1/instructor/analytics/overview')
      .set(bearer(bilalToken));
    expect(response.status).toBe(200);
    const overview = response.body.data;
    expect(overview.totalCourses).toBe(3);
    expect(overview.totalStudentsTaught).toBe(5);
    expect(overview.totalEnrollments).toBe(6);

    const reactCourse = overview.courses.find(
      (course: { courseTitle: string }) => course.courseTitle === 'React for Beginners',
    );
    expect(reactCourse).toMatchObject({
      enrollmentCount: 3,
      completedCount: 2,
      completionRate: 67,
      averageQuizScore: 67,
      quizAttempts: 2,
      studentsTaught: 3,
    });
    const nodeCourse = overview.courses.find(
      (course: { courseTitle: string }) => course.courseTitle === 'Node.js API Development',
    );
    expect(nodeCourse).toMatchObject({
      enrollmentCount: 3,
      completedCount: 0,
      completionRate: 0,
      averageQuizScore: 67,
      quizAttempts: 1,
      studentsTaught: 3,
    });
    const draftCourse = overview.courses.find(
      (course: { courseTitle: string }) => course.courseTitle === 'Advanced React Patterns',
    );
    expect(draftCourse).toMatchObject({
      enrollmentCount: 0,
      completedCount: 0,
      completionRate: null,
      averageQuizScore: null,
      quizAttempts: 0,
      studentsTaught: 0,
    });
  });

  it('reports Sara’s own courses only — never Bilal’s', async () => {
    const response = await request(app)
      .get('/api/v1/instructor/analytics/overview')
      .set(bearer(saraToken));
    expect(response.status).toBe(200);
    const overview = response.body.data;
    expect(overview.totalCourses).toBe(3);
    expect(overview.totalStudentsTaught).toBe(2);
    expect(overview.totalEnrollments).toBe(2);
    expect(
      overview.courses.some(
        (course: { courseTitle: string }) => course.courseTitle === 'React for Beginners',
      ),
    ).toBe(false);
  });

  it('forbids students from instructor analytics', async () => {
    const response = await request(app)
      .get('/api/v1/instructor/analytics/overview')
      .set(bearer(studentToken));
    expect(response.status).toBe(403);
  });
});

describe('instructor course analytics', () => {
  it('reports per-lesson completion and per-question rates for the owner', async () => {
    const response = await request(app)
      .get(`/api/v1/instructor/analytics/courses/${reactCourseId}`)
      .set(bearer(bilalToken));
    expect(response.status).toBe(200);
    const analytics = response.body.data;
    expect(analytics.course.title).toBe('React for Beginners');
    expect(analytics.enrollmentCount).toBe(3);
    expect(analytics.completedCount).toBe(2);
    expect(analytics.completionRate).toBe(67);
    expect(analytics.studentsTaught).toBe(3);

    expect(analytics.lessons).toHaveLength(4);
    for (const lesson of analytics.lessons) {
      expect(lesson.completedCount).toBe(2);
      expect(lesson.enrolledStudents).toBe(3);
      expect(lesson.completionRate).toBe(67);
    }

    expect(analytics.quizzes).toHaveLength(1);
    const quizAnalytics = analytics.quizzes[0];
    expect(quizAnalytics.quiz.title).toBe('React Basics Check');
    expect(quizAnalytics.totalAttempts).toBe(2);
    expect(quizAnalytics.submittedAttempts).toBe(2);
    expect(quizAnalytics.passedAttempts).toBe(1);
    expect(quizAnalytics.passRate).toBe(50);
    expect(quizAnalytics.averagePercentage).toBe(67);
    expect(quizAnalytics.questions).toHaveLength(3);
    expect(quizAnalytics.questions[0]).toMatchObject({
      answeredCount: 2,
      correctCount: 2,
      correctRate: 100,
    });
    expect(quizAnalytics.questions[1]).toMatchObject({
      answeredCount: 2,
      correctCount: 1,
      correctRate: 50,
    });
    expect(quizAnalytics.questions[2]).toMatchObject({
      answeredCount: 2,
      correctCount: 1,
      correctRate: 50,
    });
  });

  it('reports partial lesson completion for an active (unfinished) course', async () => {
    const response = await request(app)
      .get(`/api/v1/instructor/analytics/courses/${nodeCourseId}`)
      .set(bearer(bilalToken));
    expect(response.status).toBe(200);
    const analytics = response.body.data;
    expect(analytics.enrollmentCount).toBe(3);
    expect(analytics.completedCount).toBe(0);
    expect(analytics.completionRate).toBe(0);
    // The seed has danish through lesson 0 only, fatima through
    // lessons 0–1, and hamza through nothing — and nobody finished
    // the course, so completions taper off across the lessons.
    expect(analytics.lessons).toHaveLength(5);
    expect(analytics.lessons[0]).toMatchObject({
      completedCount: 2,
      enrolledStudents: 3,
      completionRate: 67,
    });
    expect(analytics.lessons[1]).toMatchObject({
      completedCount: 1,
      enrolledStudents: 3,
      completionRate: 33,
    });
    expect(analytics.lessons[2]).toMatchObject({
      completedCount: 0,
      enrolledStudents: 3,
      completionRate: 0,
    });
    expect(analytics.lessons[3]).toMatchObject({
      completedCount: 0,
      enrolledStudents: 3,
      completionRate: 0,
    });
    expect(analytics.lessons[4]).toMatchObject({
      completedCount: 0,
      enrolledStudents: 3,
      completionRate: 0,
    });
  });

  it('hides another instructor’s course with a 404', async () => {
    const response = await request(app)
      .get(`/api/v1/instructor/analytics/courses/${reactCourseId}`)
      .set(bearer(saraToken));
    expect(response.status).toBe(404);
  });

  it('forbids students and 404s unknown courses', async () => {
    const studentResponse = await request(app)
      .get(`/api/v1/instructor/analytics/courses/${reactCourseId}`)
      .set(bearer(studentToken));
    expect(studentResponse.status).toBe(403);
    const unknownResponse = await request(app)
      .get('/api/v1/instructor/analytics/courses/000000000000000000000000')
      .set(bearer(bilalToken));
    expect(unknownResponse.status).toBe(404);
  });
});
