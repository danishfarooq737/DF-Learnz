/** Liveness payload returned by GET /api/v1/health. Mirrors the backend type. */
export interface HealthStatus {
  status: 'ok';
  service: string;
  version: string;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
}

export type UserRole = 'student' | 'instructor' | 'admin';

/** The safe public shape of the authenticated user. Mirrors the backend SafeUser. */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  emailVerified: boolean;
  status: 'active' | 'suspended';
  avatarUrl?: string;
  bio?: string;
  createdAt: string;
  updatedAt: string;
}

/** Course lifecycle states (Sprint 3). The status IS the approval workflow state. */
export type CourseStatus = 'draft' | 'submitted' | 'approved' | 'published' | 'archived';

export type CourseDifficulty = 'beginner' | 'intermediate' | 'advanced';

export type CourseSort = 'newest' | 'oldest' | 'title' | 'priceAsc' | 'priceDesc';

/** A category, as returned by GET /api/v1/categories. */
export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

/** A course in list + detail responses. Mirrors the backend CourseView. */
export interface Course {
  id: string;
  title: string;
  slug: string;
  description: string;
  thumbnailUrl?: string;
  category: { id: string; name: string; slug: string };
  instructor: { id: string; name: string; avatarUrl?: string; bio?: string };
  difficulty: CourseDifficulty;
  language: string;
  learningObjectives: string[];
  prerequisites: string[];
  tags: string[];
  price: number;
  isFree: boolean;
  status: CourseStatus;
  lessonCount: number;
  sectionCount: number;
  totalDurationSeconds: number;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

/** The pagination block every list response carries. */
export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

/** GET /api/v1/courses (and /courses/my, /admin/courses) response data. */
export interface CourseListResponse {
  courses: Course[];
  pagination: PaginationMeta;
}

/** A lesson. `content` is only present for the course owner / admin. */
export interface Lesson {
  id: string;
  title: string;
  description?: string;
  type: 'video' | 'text' | 'resource' | 'external';
  content?: string;
  durationSeconds: number;
  order: number;
  createdAt: string;
  updatedAt: string;
}

/** A curriculum section with its lessons. */
export interface CurriculumSection {
  id: string;
  title: string;
  order: number;
  lessonCount: number;
  totalDurationSeconds: number;
  lessons: Lesson[];
}

/** GET /api/v1/courses/:courseId/curriculum response data. */
export interface CurriculumResponse {
  course: { id: string; title: string; slug: string; status: CourseStatus };
  sections: CurriculumSection[];
}

/** Enrollment lifecycle states (Sprint 4). */
export type EnrollmentStatus = 'active' | 'withdrawn' | 'completed';

/** An enrollment with its course summary and real progress. */
export interface Enrollment {
  id: string;
  student: { id: string; name: string; email: string };
  course: {
    id: string;
    title: string;
    slug: string;
    thumbnailUrl?: string;
    price: number;
    isFree: boolean;
    status: CourseStatus;
  };
  status: EnrollmentStatus;
  enrolledAt: string;
  progressPercentage: number;
  completedLessons: number;
  totalLessons: number;
  nextLesson: { id: string; title: string } | null;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/enrollments/my response data. */
export interface EnrollmentListResponse {
  enrollments: Enrollment[];
  pagination: PaginationMeta;
}

/** GET /api/v1/courses/:courseId/enrollment response data. */
export interface EnrollmentStatusResponse {
  enrolled: boolean;
  enrollment: Enrollment | null;
}

export type LessonProgressStatus = 'not_started' | 'in_progress' | 'completed';

/** One lesson's progress inside a course-progress response. */
export interface CourseProgressLesson {
  lessonId: string;
  sectionId: string;
  title: string;
  type: Lesson['type'];
  durationSeconds: number;
  order: number;
  status: LessonProgressStatus;
  completedAt?: string;
  lastPositionSeconds: number;
}

/** GET /api/v1/courses/:courseId/progress response data. */
export interface CourseProgressResponse {
  course: { id: string; title: string; slug: string };
  enrollmentStatus: EnrollmentStatus;
  totalLessons: number;
  completedLessons: number;
  progressPercentage: number;
  lessons: CourseProgressLesson[];
}

/** Quiz lifecycle states (Sprint 5). */
export type QuizStatus = 'draft' | 'published';

/** Question kinds (Sprint 5). */
export type QuestionType =
  | 'multiple_choice'
  | 'multiple_select'
  | 'true_false'
  | 'short_answer';

/** A quiz. Mirrors the backend QuizView. */
export interface Quiz {
  id: string;
  courseId: string;
  lessonId?: string;
  title: string;
  description?: string;
  timeLimitMinutes: number | null;
  passingScorePercent: number;
  maxAttempts: number | null;
  shuffleQuestions: boolean;
  shuffleAnswers: boolean;
  status: QuizStatus;
  /** True when the quiz was generated by AI (Sprint 6) — shown as a badge in the builder. */
  aiGenerated: boolean;
  aiGeneratedAt?: string;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
}

/** A published quiz as an enrolled student sees it in the available list. */
export interface AvailableQuiz extends Quiz {
  attemptsUsed: number;
  attemptsRemaining: number | null;
}

/** A question. Correct answers are only present in the instructor view / review. */
export interface QuizQuestion {
  id: string;
  quizId: string;
  type: QuestionType;
  questionText: string;
  options: { text: string }[];
  correctOptionIndex?: number;
  correctOptionIndexes?: number[];
  correctBoolean?: boolean;
  correctAnswerText?: string;
  acceptedKeywords?: string[];
  points: number;
  explanation?: string;
  order: number;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/quizzes/:quizId response data (instructor detail). */
export interface QuizDetailResponse {
  quiz: Quiz;
  questions: QuizQuestion[];
}

/** Attempt lifecycle states (Sprint 5). */
export type AttemptStatus = 'in_progress' | 'submitted' | 'expired' | 'abandoned';

/** A submitted answer value, in the order the options were displayed. */
export type AnswerValue = number | number[] | boolean | string;

/** One attempt in list responses. */
export interface AttemptSummary {
  id: string;
  quizId: string;
  quizTitle: string;
  courseId: string;
  courseTitle?: string;
  student?: { id: string; name: string; email: string };
  status: AttemptStatus;
  score: number;
  totalPoints: number;
  percentage: number;
  passed: boolean;
  startedAt: string;
  submittedAt?: string;
  timeSpentSeconds?: number;
}

/** GET /api/v1/attempts/my and /quizzes/:quizId/attempts/my response data. */
export interface AttemptListResponse {
  attempts: AttemptSummary[];
  pagination: PaginationMeta;
}

/** A question as presented mid-attempt: no correct answers, no explanation. */
export interface AttemptQuestion {
  id: string;
  type: QuestionType;
  questionText: string;
  options: { text: string }[];
  points: number;
  order: number;
}

/** The live attempt a student is taking. */
export interface AttemptInProgress {
  id: string;
  quizId: string;
  quizTitle: string;
  courseId: string;
  status: 'in_progress';
  questions: AttemptQuestion[];
  totalPoints: number;
  timeLimitMinutes: number | null;
  passingScorePercent: number;
  startedAt: string;
  expiresAt?: string;
}

/** One question in a submitted attempt's review. */
export interface AttemptReviewItem {
  questionId: string;
  questionText: string;
  type: QuestionType;
  options: { text: string }[];
  selectedAnswer?: AnswerValue;
  correctAnswer: AnswerValue;
  acceptedKeywords?: string[];
  isCorrect: boolean;
  pointsEarned: number;
  points: number;
  explanation?: string;
}

/** A scored attempt with its full per-question review. */
export interface AttemptReview {
  id: string;
  quizId: string;
  quizTitle: string;
  courseId: string;
  status: 'submitted' | 'expired';
  score: number;
  totalPoints: number;
  percentage: number;
  passed: boolean;
  passingScorePercent: number;
  startedAt: string;
  submittedAt: string;
  timeSpentSeconds: number;
  review: AttemptReviewItem[];
}

/** One question's stats in the instructor analytics view. */
export interface QuestionStat {
  questionId: string;
  questionText: string;
  type: QuestionType;
  answeredCount: number;
  correctCount: number;
  correctRate: number | null;
}

/** GET /api/v1/quizzes/:quizId/attempts response data (instructor analytics). */
export interface QuizAnalyticsResponse {
  quiz: Quiz;
  totalAttempts: number;
  submittedAttempts: number;
  passedAttempts: number;
  passRate: number | null;
  averagePercentage: number | null;
  questions: QuestionStat[];
  attempts: AttemptSummary[];
  pagination: PaginationMeta;
}

/** Difficulty levels the AI quiz generator accepts (Sprint 6). */
export type AiDifficulty = 'beginner' | 'intermediate' | 'advanced';

/** POST /api/v1/courses/:courseId/ai/generate-quiz request body. */
export interface GenerateQuizRequest {
  lessonId: string;
  questionCount: number;
  difficulty: AiDifficulty;
  title?: string;
}

/** POST /api/v1/courses/:courseId/ai/generate-quiz response data. */
export interface GenerateQuizResponse {
  quiz: Quiz;
  questions: QuizQuestion[];
}

/** Lesson summary sources (Sprint 6). */
export type LessonSummarySource = 'lesson-text' | 'title-and-description';

/** A cached AI lesson summary, or nulls when none exists yet. */
export interface LessonSummary {
  lessonId: string;
  courseId: string;
  summary: string | null;
  generatedAt: string | null;
  source: LessonSummarySource | null;
  provider: string | null;
  providerModel: string | null;
}

/** One lesson/course the assistant grounded its answer in. */
export interface AssistantSource {
  courseId: string;
  courseTitle: string;
  lessonId: string;
  lessonTitle: string;
}

/** POST /api/v1/ai/assistant/chat response data. */
export interface AssistantChatResponse {
  answer: string;
  sources: AssistantSource[];
  grounded: boolean;
  provider: string;
  model: string;
}

/** One feature row of an AI usage summary. */
export interface AiUsageEntry {
  feature: 'quiz_generation' | 'lesson_summary' | 'assistant_chat';
  requestCount: number;
  tokensUsed: number | null;
  lastUsedAt: string | null;
  uniqueUsers?: number;
}

/** GET /api/v1/ai/usage/my response data. */
export interface MyAiUsageResponse {
  usage: AiUsageEntry[];
}

/** GET /api/v1/admin/ai/usage response data. */
export interface AdminAiUsageResponse {
  features: AiUsageEntry[];
  totalRequests: number;
  totalTokensUsed: number | null;
}

/** A certificate. Mirrors the backend CertificateView. */
export interface Certificate {
  id: string;
  certificateId: string;
  student: { id: string; name: string };
  course: { id: string; title: string };
  enrollmentId: string;
  issuedAt: string;
  verificationUrl: string;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/certificates/my response data. */
export interface CertificateListResponse {
  certificates: Certificate[];
  pagination: PaginationMeta;
}

/** What the public verification endpoint returns (no private data). */
export interface CertificateVerification {
  certificateId: string;
  valid: true;
  studentName: string;
  courseTitle: string;
  issuedAt: string;
  verificationUrl: string;
}

/** Social Publisher platforms. Mirrors the backend SOCIAL_PLATFORMS. */
export type SocialPlatform = 'instagram' | 'facebook' | 'tiktok';

/** One platform's outcome for a published social post. */
export interface SocialPlatformResult {
  platform: SocialPlatform;
  status: 'published' | 'failed' | 'not_configured' | 'draft';
  externalPostId?: string;
  error?: string;
  publishedAt?: string;
}

/** A published social post (admin history entry). */
export interface SocialPost {
  id: string;
  imageUrl: string;
  caption: string;
  hashtags: string[];
  platforms: SocialPlatformResult[];
  aiGenerated: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/admin/social-publisher/posts response data. */
export interface SocialPostListResponse {
  posts: SocialPost[];
  pagination: PaginationMeta;
}

/** POST /api/v1/admin/social-publisher/caption response data. */
export interface GeneratedCaption {
  caption: string;
  hashtags: string[];
  provider: string;
}

/** GET /api/v1/admin/social-publisher/config response data. */
export interface SocialPublisherConfig {
  platforms: Record<SocialPlatform, boolean>;
}

/** A connected social account. Mirrors the backend SocialAccountView — never includes tokens. */
export interface SocialAccount {
  id: string;
  platform: SocialPlatform;
  platformUserId: string;
  displayName: string;
  avatarUrl?: string;
  pageId?: string;
  pageName?: string;
  instagramBusinessAccountId?: string;
  scopes: string[];
  status: 'active' | 'expired' | 'revoked';
  isActive: boolean;
  tokenExpiresAt?: string;
  connectedAt: string;
  lastRefreshedAt?: string;
}

/** Notification types (Sprint 7). */
export type NotificationType =
  | 'course_approved'
  | 'course_rejected'
  | 'course_published'
  | 'enrollment_confirmed'
  | 'enrollment_new'
  | 'quiz_passed'
  | 'quiz_failed'
  | 'certificate_issued';

/** A notification. Mirrors the backend NotificationView. */
export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  courseId?: string;
  quizId?: string;
  certificateId?: string;
  enrollmentId?: string;
  read: boolean;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/notifications response data. */
export interface NotificationListResponse {
  notifications: AppNotification[];
  pagination: PaginationMeta;
}

/** --- Sprint 8: Analytics & Admin --------------------------------------- */

/** A course in the admin list, with real engagement stats. Mirrors the backend AdminCourseView. */
export interface AdminCourse extends Course {
  enrollmentCount: number;
  completedCount: number;
  completionRate: number | null;
  averageQuizScore: number | null;
  quizAttempts: number;
}

/** GET /api/v1/admin/courses response data. */
export interface AdminCourseListResponse {
  courses: AdminCourse[];
  pagination: PaginationMeta;
}

/** GET /api/v1/admin/analytics/overview response data. Every number comes from real DB aggregations. */
export interface AdminOverview {
  users: {
    total: number;
    byRole: { student: number; instructor: number; admin: number };
  };
  courses: {
    total: number;
    byStatus: Record<CourseStatus, number>;
  };
  enrollments: {
    total: number;
    active: number;
    completed: number;
    withdrawn: number;
  };
  certificates: { total: number };
  quizAttempts: {
    total: number;
    submitted: number;
    passed: number;
    passRate: number | null;
    averagePercentage: number | null;
  };
  aiUsage: {
    totalRequests: number;
    totalTokensUsed: number | null;
    byFeature: Array<{ feature: string; requests: number; tokensUsed: number }>;
  };
}

/** One day of the trends series. Days with no activity are present with zeros. */
export interface TrendDay {
  date: string;
  newUsers: number;
  newEnrollments: number;
  completedEnrollments: number;
  certificatesIssued: number;
}

/** GET /api/v1/admin/analytics/trends response data. */
export interface TrendsResponse {
  days: number;
  from: string;
  to: string;
  series: TrendDay[];
}

/** Per-course row of the instructor analytics overview. */
export interface InstructorCourseAnalytics {
  courseId: string;
  courseTitle: string;
  courseStatus: CourseStatus;
  enrollmentCount: number;
  completedCount: number;
  completionRate: number | null;
  averageQuizScore: number | null;
  quizAttempts: number;
  studentsTaught: number;
}

/** GET /api/v1/instructor/analytics/overview response data. */
export interface InstructorOverview {
  totalCourses: number;
  totalStudentsTaught: number;
  totalEnrollments: number;
  courses: InstructorCourseAnalytics[];
}

/** Per-lesson completion inside a course analytics detail. */
export interface LessonAnalytics {
  lessonId: string;
  lessonTitle: string;
  sectionTitle: string;
  order: number;
  completedCount: number;
  enrolledStudents: number;
  completionRate: number | null;
}

/** Per-question correct rate inside a quiz analytics block. */
export interface QuestionAnalytics {
  questionId: string;
  questionText: string;
  answeredCount: number;
  correctCount: number;
  correctRate: number | null;
}

/** One quiz's analytics inside a course analytics detail. */
export interface QuizAnalytics {
  quiz: { id: string; title: string; passingScorePercent: number };
  totalAttempts: number;
  submittedAttempts: number;
  passedAttempts: number;
  passRate: number | null;
  averagePercentage: number | null;
  questions: QuestionAnalytics[];
}

/** GET /api/v1/instructor/analytics/courses/:courseId response data. */
export interface InstructorCourseDetailAnalytics {
  course: { id: string; title: string; status: CourseStatus };
  enrollmentCount: number;
  completedCount: number;
  completionRate: number | null;
  studentsTaught: number;
  lessons: LessonAnalytics[];
  quizzes: QuizAnalytics[];
}

/** GET /api/v1/admin/users response data. */
export interface AdminUserListResponse {
  users: AuthUser[];
  pagination: PaginationMeta;
}

/** --- Engagement group: Forum, Gamification, Notes & Bookmarks ------- */

/** One forum thread. Mirrors the backend ForumThreadView. */
export interface ForumThread {
  id: string;
  courseId: string;
  title: string;
  body: string;
  author: { id: string; name: string };
  isLocked: boolean;
  replyCount: number;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/courses/:courseId/forum/threads response data. */
export interface ForumThreadListResponse {
  threads: ForumThread[];
  pagination: PaginationMeta;
}

/** One forum post (answer or reply). Mirrors the backend ForumPostView. */
export interface ForumPost {
  id: string;
  threadId: string;
  author: { id: string; name: string };
  body: string;
  parentPostId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/courses/:courseId/forum/threads/:threadId response data. */
export interface ForumThreadDetailResponse {
  thread: ForumThread;
  posts: ForumPost[];
  pagination: PaginationMeta;
}

/** One user's points, badges and streak. Mirrors the backend GamificationSummaryView. */
export interface GamificationSummary {
  user: { id: string; name: string };
  points: number;
  lessonsCompletedCount: number;
  quizzesPassedCount: number;
  currentStreak: number;
  longestStreak: number;
  badges: string[];
}

/** GET /api/v1/gamification/my response data. */
export interface GamificationSummaryResponse {
  summary: GamificationSummary;
}

/** One leaderboard row. Mirrors the backend LeaderboardEntryView. */
export interface LeaderboardEntry {
  rank: number;
  user: { id: string; name: string };
  points: number;
  currentStreak: number;
  badges: string[];
}

/** GET /api/v1/gamification/leaderboard response data. */
export interface LeaderboardResponse {
  leaderboard: LeaderboardEntry[];
}

/** A personal lesson note. Mirrors the backend LessonNoteView. */
export interface LessonNote {
  id: string;
  lessonId: string;
  lessonTitle?: string;
  courseId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/notes/my response data. */
export interface LessonNoteListResponse {
  notes: LessonNote[];
  pagination: PaginationMeta;
}

/** A lesson bookmark. Mirrors the backend LessonBookmarkView. */
export interface LessonBookmark {
  id: string;
  lessonId: string;
  lessonTitle?: string;
  courseId: string;
  createdAt: string;
}

/** GET /api/v1/bookmarks/my response data. */
export interface LessonBookmarkListResponse {
  bookmarks: LessonBookmark[];
  pagination: PaginationMeta;
}

/** One audit log entry. Mirrors the backend AuditLogView. */
export interface AuditLogEntry {
  id: string;
  actor: { id: string; name: string; email: string };
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

/** GET /api/v1/admin/audit-logs response data. */
export interface AuditLogListResponse {
  auditLogs: AuditLogEntry[];
  pagination: PaginationMeta;
}

/** --- Commerce & reporting: bundles, coupons, advanced analytics, reports --- */

/** One course inside a bundle. */
export interface BundleCourse {
  id: string;
  title: string;
  slug: string;
  price: number;
  status: string;
}

/** A course bundle. Mirrors the backend BundleView. */
export interface Bundle {
  id: string;
  name: string;
  description: string;
  courses: BundleCourse[];
  price: number;
  enrollmentCount: number;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/bundles and /api/v1/admin/bundles response data. */
export interface BundleListResponse {
  bundles: Bundle[];
  pagination: PaginationMeta;
}

/** POST /api/v1/bundles/:bundleId/enroll response data. */
export interface BundleEnrollmentResponse {
  bundle: Bundle;
  enrollments: Array<{ courseId: string; courseTitle: string; status: string }>;
}

/** A discount coupon. Mirrors the backend CouponView. */
export interface Coupon {
  id: string;
  code: string;
  type: 'percentage' | 'fixed';
  value: number;
  expiresAt: string;
  usageLimit: number | null;
  usedCount: number;
  remainingUses: number | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/admin/coupons response data. */
export interface CouponListResponse {
  coupons: Coupon[];
  pagination: PaginationMeta;
}

/** POST /api/v1/coupons/validate and /apply response data. */
export interface CouponValidation {
  code: string;
  type: 'percentage' | 'fixed';
  value: number;
  originalPrice: number;
  discountAmount: number;
  discountedPrice: number;
}

/** One row of the best-sellers ranking. */
export interface BestSeller {
  courseId: string;
  courseTitle: string;
  instructorName: string;
  enrollmentCount: number;
  completedCount: number;
  completionRate: number | null;
}

/** GET .../analytics/best-sellers response data. */
export interface BestSellersResponse {
  bestSellers: BestSeller[];
}

/** One lesson where students get stuck (lowest completion first). */
export interface StuckLesson {
  lessonId: string;
  title: string;
  order: number;
  completedCount: number;
  enrolledStudents: number;
  completionRate: number | null;
  dropOffRate: number | null;
}

/** GET .../analytics/courses/:courseId/stuck-lessons response data. */
export interface StuckLessonsResponse {
  course: { id: string; title: string; status: CourseStatus };
  enrollmentCount: number;
  lessons: StuckLesson[];
}

/** One day of the enrollment-trends series. */
export interface EnrollmentTrendDay {
  date: string;
  newEnrollments: number;
}

/** GET /api/v1/admin/analytics/enrollment-trends response data. */
export interface EnrollmentTrendsResponse {
  startDate: string;
  endDate: string;
  totalEnrollments: number;
  series: EnrollmentTrendDay[];
}
