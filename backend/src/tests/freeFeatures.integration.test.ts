import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { BundleModel } from '../modules/bundles/bundle.model';
import { CategoryModel } from '../modules/categories/category.model';
import { CouponModel } from '../modules/coupons/coupon.model';
import { CourseModel } from '../modules/courses/course.model';
import { CourseSectionModel } from '../modules/curriculum/section.model';
import { LessonModel } from '../modules/curriculum/lesson.model';
import { EnrollmentModel } from '../modules/enrollments/enrollment.model';
import { ForumPostModel, ForumThreadModel } from '../modules/forum/forum.model';
import {
  GamificationEventModel,
  UserPointsModel,
} from '../modules/gamification/gamification.model';
import { LessonNoteModel, LessonBookmarkModel } from '../modules/notes/notes.model';
import { LessonProgressModel } from '../modules/progress/lessonProgress.model';
import { SocialPostModel } from '../modules/social-publisher/socialPost.model';
import { startStandaloneTestMongo, stopTestMongo } from './testMongo';
import {
  bearer,
  completeLessonViaApi,
  createPublishedCourseWithLessons,
  enrollViaApi,
  loginAs,
} from './helpers';

/**
 * Free-features integration test: the whole journey through the real
 * createApp() (not test-only router mounts) — auth → course → enroll →
 * lesson complete (gamification hook) → forum → notes/bookmarks →
 * quiz pass (gamification hook) → bundle enroll → coupon validate/apply →
 * analytics → CSV export → social publisher (stub AI, unconfigured
 * platforms) → regression checks on the pre-existing routes.
 */
const app = createApp();

let mongoServer: MongoMemoryServer;

beforeAll(async () => {
  mongoServer = await startStandaloneTestMongo();
  await CourseModel.ensureIndexes();
  await CategoryModel.ensureIndexes();
  await CourseSectionModel.ensureIndexes();
  await LessonModel.ensureIndexes();
  await EnrollmentModel.ensureIndexes();
  await LessonProgressModel.ensureIndexes();
  await ForumThreadModel.ensureIndexes();
  await ForumPostModel.ensureIndexes();
  await UserPointsModel.ensureIndexes();
  await GamificationEventModel.ensureIndexes();
  await LessonNoteModel.ensureIndexes();
  await LessonBookmarkModel.ensureIndexes();
  await BundleModel.ensureIndexes();
  await CouponModel.ensureIndexes();
  await SocialPostModel.ensureIndexes();
}, 300_000);

afterAll(async () => {
  await stopTestMongo(mongoServer);
});

async function createQuizWithQuestions(
  instructorToken: string,
  courseId: string,
): Promise<{ quizId: string; mcqId: string; shortId: string }> {
  const quiz = await request(app)
    .post(`/api/v1/courses/${courseId}/quizzes`)
    .set(bearer(instructorToken))
    .send({ title: 'TypeScript Basics Quiz', description: 'Check your basics.', passingScorePercent: 70 });
  expect(quiz.status).toBe(201);
  const quizId = quiz.body.data.quiz.id as string;
  const mcq = await request(app)
    .post(`/api/v1/quizzes/${quizId}/questions`)
    .set(bearer(instructorToken))
    .send({
      type: 'multiple_choice',
      questionText: 'What is 2 + 2?',
      options: [{ text: '3' }, { text: '4' }, { text: '5' }],
      correctOptionIndex: 1,
      points: 2,
      explanation: '2 + 2 is 4.',
    });
  expect(mcq.status).toBe(201);
  const short = await request(app)
    .post(`/api/v1/quizzes/${quizId}/questions`)
    .set(bearer(instructorToken))
    .send({
      type: 'short_answer',
      questionText: 'What is the capital of France?',
      correctAnswerText: 'Paris',
      points: 3,
      explanation: 'The capital of France is Paris.',
    });
  expect(short.status).toBe(201);
  const published = await request(app)
    .post(`/api/v1/quizzes/${quizId}/publish`)
    .set(bearer(instructorToken));
  expect(published.status).toBe(200);
  return {
    quizId,
    mcqId: mcq.body.data.question.id as string,
    shortId: short.body.data.question.id as string,
  };
}

describe('free features end-to-end (real app mounts)', () => {
  it('runs the full student journey and every new admin flow', async () => {
    const instructor = await loginAs(app, 'instructor');
    const admin = await loginAs(app, 'admin');
    const student = await loginAs(app, 'student');

    const { courseId, lessonIds } = await createPublishedCourseWithLessons(
      app,
      instructor.token,
      admin.token,
    );
    const secondCourse = await createPublishedCourseWithLessons(
      app,
      instructor.token,
      admin.token,
    );

    // Enroll + regression: pre-existing routes still work.
    expect((await enrollViaApi(app, student.token, courseId)).status).toBe(201);
    const myEnrollments = await request(app)
      .get('/api/v1/enrollments/my')
      .set(bearer(student.token));
    expect(myEnrollments.status).toBe(200);
    const catalog = await request(app).get('/api/v1/courses').set(bearer(student.token));
    expect(catalog.status).toBe(200);

    // Lesson complete awards gamification points through the wired hook.
    await completeLessonViaApi(app, student.token, courseId, lessonIds[0] as string);
    const gamification = await request(app)
      .get('/api/v1/gamification/my')
      .set(bearer(student.token));
    expect(gamification.status).toBe(200);
    expect(gamification.body.data.summary.points).toBe(10);
    expect(gamification.body.data.summary.badges).toContain('first_lesson');
    const leaderboard = await request(app)
      .get('/api/v1/gamification/leaderboard?limit=10')
      .set(bearer(student.token));
    expect(leaderboard.status).toBe(200);
    expect(leaderboard.body.data.leaderboard).toHaveLength(1);
    expect(leaderboard.body.data.leaderboard[0].points).toBe(10);
    expect(leaderboard.body.data.leaderboard[0].rank).toBe(1);

    // Forum: ask, instructor answers, reply.
    const thread = await request(app)
      .post(`/api/v1/courses/${courseId}/forum/threads`)
      .set(bearer(student.token))
      .send({ title: 'How do hooks work?', body: 'I am stuck on useEffect.' });
    expect(thread.status).toBe(201);
    const threadId = thread.body.data.thread.id as string;
    const answer = await request(app)
      .post(`/api/v1/courses/${courseId}/forum/threads/${threadId}/posts`)
      .set(bearer(instructor.token))
      .send({ body: 'Think of useEffect as a side-effect hook.' });
    expect(answer.status).toBe(201);
    const reply = await request(app)
      .post(`/api/v1/courses/${courseId}/forum/threads/${threadId}/posts`)
      .set(bearer(student.token))
      .send({ body: 'That helps, thanks!', parentPostId: answer.body.data.post.id as string });
    expect(reply.status).toBe(201);

    // Notes + bookmarks on real lessons.
    const note = await request(app)
      .post(`/api/v1/lessons/${lessonIds[0] as string}/notes`)
      .set(bearer(student.token))
      .send({ content: 'Remember: hooks run after render.', courseId });
    expect(note.status).toBe(201);
    const bookmark = await request(app)
      .post(`/api/v1/lessons/${lessonIds[1] as string}/bookmarks`)
      .set(bearer(student.token))
      .send({ courseId });
    expect(bookmark.status).toBe(201);
    const myNotes = await request(app).get('/api/v1/notes/my').set(bearer(student.token));
    expect(myNotes.status).toBe(200);
    expect(myNotes.body.data.notes).toHaveLength(1);
    const myBookmarks = await request(app)
      .get('/api/v1/bookmarks/my')
      .set(bearer(student.token));
    expect(myBookmarks.status).toBe(200);
    expect(myBookmarks.body.data.bookmarks).toHaveLength(1);

    // Quiz pass awards +20 through the wired hook (10 + 20 = 30).
    const { quizId, mcqId, shortId } = await createQuizWithQuestions(
      instructor.token,
      courseId,
    );
    const attempt = await request(app)
      .post(`/api/v1/quizzes/${quizId}/attempts`)
      .set(bearer(student.token));
    expect(attempt.status).toBe(201);
    const attemptId = attempt.body.data.attempt.id as string;
    const submitted = await request(app)
      .post(`/api/v1/attempts/${attemptId}/submit`)
      .set(bearer(student.token))
      .send({
        answers: [
          { questionId: mcqId, selectedAnswer: 1 },
          { questionId: shortId, selectedAnswer: 'Paris' },
        ],
      });
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.attempt.passed).toBe(true);
    const afterQuiz = await request(app)
      .get('/api/v1/gamification/my')
      .set(bearer(student.token));
    expect(afterQuiz.body.data.summary.points).toBe(30);
    expect(afterQuiz.body.data.summary.badges).toContain('first_quiz');

    // Bundle: one enrollment grants access to both courses.
    const bundle = await request(app)
      .post('/api/v1/admin/bundles')
      .set(bearer(admin.token))
      .send({
        name: 'Full-Stack Starter Pack',
        description: 'Two courses, one enrollment.',
        courses: [courseId, secondCourse.courseId],
        price: 49,
      });
    expect(bundle.status).toBe(201);
    const bundleId = bundle.body.data.bundle.id as string;
    const bundleEnroll = await request(app)
      .post(`/api/v1/bundles/${bundleId}/enroll`)
      .set(bearer(student.token));
    expect(bundleEnroll.status).toBe(201);
    const secondProgress = await request(app)
      .get(`/api/v1/courses/${secondCourse.courseId}/progress`)
      .set(bearer(student.token));
    expect(secondProgress.status).toBe(200);
    const myBundles = await request(app)
      .get('/api/v1/bundles/my')
      .set(bearer(student.token));
    expect(myBundles.status).toBe(200);
    expect(myBundles.body.data.bundles).toHaveLength(1);

    // Coupon: validate previews, apply consumes one use.
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const coupon = await request(app)
      .post('/api/v1/admin/coupons')
      .set(bearer(admin.token))
      .send({ code: 'SAVE20', type: 'percentage', value: 20, expiresAt: future, usageLimit: 5, active: true });
    expect(coupon.status).toBe(201);
    const validated = await request(app)
      .post('/api/v1/coupons/validate')
      .set(bearer(student.token))
      .send({ code: 'SAVE20', price: 100 });
    expect(validated.status).toBe(200);
    expect(validated.body.data.discountedPrice).toBe(80);
    const applied = await request(app)
      .post('/api/v1/coupons/apply')
      .set(bearer(student.token))
      .send({ code: 'SAVE20', price: 100 });
    expect(applied.status).toBe(200);
    expect(applied.body.data.discountedPrice).toBe(80);
    const expired = await request(app)
      .post('/api/v1/admin/coupons')
      .set(bearer(admin.token))
      .send({ code: 'OLD10', type: 'percentage', value: 10, expiresAt: '2020-01-01T00:00:00.000Z', usageLimit: 5, active: true });
    expect(expired.status).toBe(201);
    const expiredCheck = await request(app)
      .post('/api/v1/coupons/validate')
      .set(bearer(student.token))
      .send({ code: 'OLD10', price: 100 });
    expect(expiredCheck.status).toBe(400);

    // Advanced analytics on real data.
    const bestSellers = await request(app)
      .get('/api/v1/admin/analytics/best-sellers?limit=5')
      .set(bearer(admin.token));
    expect(bestSellers.status).toBe(200);
    expect(bestSellers.body.data.bestSellers.map((course: { courseId: string }) => course.courseId)).toContain(
      courseId,
    );
    const todayKey = new Date().toISOString().slice(0, 10);
    const trends = await request(app)
      .get(`/api/v1/admin/analytics/enrollment-trends?startDate=${todayKey}&endDate=${todayKey}`)
      .set(bearer(admin.token));
    expect(trends.status).toBe(200);
    expect(trends.body.data.series).toHaveLength(1);
    expect(trends.body.data.series[0]).toEqual({ date: todayKey, newEnrollments: 2 });
    expect(trends.body.data.totalEnrollments).toBe(2);
    const stuck = await request(app)
      .get(`/api/v1/admin/analytics/courses/${courseId}/stuck-lessons`)
      .set(bearer(admin.token));
    expect(stuck.status).toBe(200);
    expect(stuck.body.data.enrollmentCount).toBe(1);
    expect(stuck.body.data.lessons).toHaveLength(3);

    // CSV export: real content, admin-only.
    const usersCsv = await request(app)
      .get('/api/v1/admin/reports/users')
      .set(bearer(admin.token));
    expect(usersCsv.status).toBe(200);
    expect(usersCsv.headers['content-type']).toContain('text/csv');
    expect(usersCsv.text.split('\r\n')[0]).toBe('id,name,email,role,createdAt');
    expect(usersCsv.text).toContain('Test student');
    const enrollmentsCsv = await request(app)
      .get('/api/v1/admin/reports/enrollments')
      .set(bearer(admin.token));
    expect(enrollmentsCsv.status).toBe(200);
    expect(enrollmentsCsv.text).toContain('Learn TypeScript');
    const coursesCsv = await request(app)
      .get('/api/v1/admin/reports/courses')
      .set(bearer(admin.token));
    expect(coursesCsv.status).toBe(200);
    expect(coursesCsv.text).toContain('Learn TypeScript');
    const studentExport = await request(app)
      .get('/api/v1/admin/reports/users')
      .set(bearer(student.token));
    expect(studentExport.status).toBe(403);

    // Social publisher: stub AI caption works, unconfigured publish refuses honestly.
    const caption = await request(app)
      .post('/api/v1/admin/social-publisher/caption')
      .set(bearer(admin.token))
      .send({ imageUrl: 'https://example.com/course.jpg', context: 'New TypeScript course' });
    expect(caption.status).toBe(200);
    expect(typeof caption.body.data.caption.caption).toBe('string');
    expect(caption.body.data.caption.caption).toContain('New TypeScript course');
    expect(caption.body.data.caption.provider).toBe('stub');
    expect(Array.isArray(caption.body.data.caption.hashtags)).toBe(true);
    const config = await request(app)
      .get('/api/v1/admin/social-publisher/config')
      .set(bearer(admin.token));
    expect(config.status).toBe(200);
    expect(config.body.data.config.platforms).toEqual({
      instagram: false,
      facebook: false,
      tiktok: false,
    });
    const publish = await request(app)
      .post('/api/v1/admin/social-publisher/publish')
      .set(bearer(admin.token))
      .send({
        imageUrl: 'https://example.com/course.jpg',
        caption: 'New course is live!',
        platforms: ['facebook', 'instagram'],
        aiGenerated: true,
      });
    expect(publish.status).toBe(503);
    const posts = await request(app)
      .get('/api/v1/admin/social-publisher/posts')
      .set(bearer(admin.token));
    expect(posts.status).toBe(200);
    expect(posts.body.data.posts).toHaveLength(0);
    const studentCaption = await request(app)
      .post('/api/v1/admin/social-publisher/caption')
      .set(bearer(student.token))
      .send({ imageUrl: 'https://example.com/course.jpg' });
    expect(studentCaption.status).toBe(403);
  });
});
