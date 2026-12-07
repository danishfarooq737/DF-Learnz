import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../database/connection';
import { ensureDatabaseIndexes } from '../database/indexes';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { hashPassword } from '../utils/password';
import { UserModel, type UserRole } from '../modules/users/user.model';
import { createCategory } from '../modules/categories/category.service';
import { createCourse, transitionCourse } from '../modules/courses/course.service';
import { createLesson, createSection } from '../modules/curriculum/curriculum.service';
import {
  createQuestion,
  createQuiz,
  publishQuiz,
  startAttempt,
  submitAttempt,
} from '../modules/quizzes/quiz.service';
import { enrollInCourse, updateLessonProgress } from '../modules/enrollments/enrollment.service';
import { CertificateModel } from '../modules/certificates/certificate.model';
import { NotificationModel } from '../modules/notifications/notification.model';
import { QuizModel } from '../modules/quizzes/quiz.model';
import type { CreateCourseInput } from '../modules/courses/course.validators';
import type { CreateQuestionInput } from '../modules/quizzes/quiz.validators';
import type { AnswerValue } from '../modules/quizzes/quizAttempt.model';

/**
 * Development seed data (brief §17). Creates 1 admin, 3 instructors,
 * 10 students, 5 categories, 8 courses (6 published, 2 draft), sections
 * and lessons, 4 published quizzes, 12 enrollments (3 completed, with
 * real certificates issued through the completion hook), and 4 quiz
 * attempts (2 passed, 2 failed).
 *
 * The seed drives the REAL service layer wherever the flow matters:
 * courses go through the approval workflow, enrollments and progress
 * through the enrollment service (so completion flips the enrollment
 * and issues the certificate), and quiz attempts through the attempt
 * flow (so pass/fail notifications are created). Users and categories
 * are plain data rows, created directly on their models.
 *
 * DEV ONLY. Never run in production: runSeed refuses when
 * NODE_ENV is "production", and the script never auto-runs on server
 * start. Every seeded account uses the same documented dev password
 * (see backend/README.md) — change it after seeding if the data ever
 * leaves this machine.
 */

/**
 * The dev password for every seeded account. Overridable with the
 * SEED_PASSWORD environment variable (Sprint 9 audit: the value was
 * previously hardcoded with no override). Dev only — the seed refuses
 * to run when NODE_ENV is "production", and the script never auto-runs
 * on server start. Change it after seeding if the data ever leaves
 * this machine.
 */
export const SEED_PASSWORD =
  process.env.SEED_PASSWORD !== undefined && process.env.SEED_PASSWORD !== ''
    ? process.env.SEED_PASSWORD
    : 'SeedPass123';
export const SEED_ADMIN_EMAIL = 'admin@dflearn.dev';

export interface SeedSummary {
  alreadySeeded: boolean;
  users: number;
  categories: number;
  courses: number;
  publishedCourses: number;
  enrollments: number;
  completedEnrollments: number;
  certificates: number;
  quizzes: number;
  attempts: number;
  notifications: number;
}

interface SeedUser {
  name: string;
  email: string;
  role: UserRole;
}

const SEED_USERS: SeedUser[] = [
  { name: 'Ayesha Khan', email: SEED_ADMIN_EMAIL, role: 'admin' },
  { name: 'Bilal Ahmed', email: 'bilal@dflearn.dev', role: 'instructor' },
  { name: 'Sara Malik', email: 'sara@dflearn.dev', role: 'instructor' },
  { name: 'Usman Tariq', email: 'usman@dflearn.dev', role: 'instructor' },
  { name: 'Danish Farooq', email: 'danish@dflearn.dev', role: 'student' },
  { name: 'Hassan Ali', email: 'hassan@dflearn.dev', role: 'student' },
  { name: 'Fatima Noor', email: 'fatima@dflearn.dev', role: 'student' },
  { name: 'Ali Raza', email: 'ali@dflearn.dev', role: 'student' },
  { name: 'Zainab Hussain', email: 'zainab@dflearn.dev', role: 'student' },
  { name: 'Omar Sheikh', email: 'omar@dflearn.dev', role: 'student' },
  { name: 'Maryam Iqbal', email: 'maryam@dflearn.dev', role: 'student' },
  { name: 'Ahmed Nawaz', email: 'ahmed@dflearn.dev', role: 'student' },
  { name: 'Sana Javed', email: 'sana@dflearn.dev', role: 'student' },
  { name: 'Hamza Yousuf', email: 'hamza@dflearn.dev', role: 'student' },
];

const SEED_CATEGORIES = [
  { name: 'Web Development', description: 'Frontend, backend and full-stack web courses.' },
  { name: 'Data Science', description: 'Python, statistics and machine learning.' },
  { name: 'UI/UX Design', description: 'Interface design, prototyping and user research.' },
  { name: 'Business', description: 'Analytics, management and entrepreneurship.' },
  { name: 'Mobile Development', description: 'Native and cross-platform mobile apps.' },
];

interface SeedCoursePlan {
  title: string;
  description: string;
  categoryName: string;
  instructorEmail: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  publish: boolean;
  lessons: Array<{
    sectionTitle: string;
    title: string;
    type: 'text' | 'video';
    content: string;
    durationSeconds: number;
  }>;
}

const TEXT_LESSON = (
  sectionTitle: string,
  title: string,
  body: string,
): SeedCoursePlan['lessons'][number] => ({
  sectionTitle,
  title,
  type: 'text',
  content: body,
  durationSeconds: 300,
});

const VIDEO_LESSON = (
  sectionTitle: string,
  title: string,
  videoUrl: string,
): SeedCoursePlan['lessons'][number] => ({
  sectionTitle,
  title,
  type: 'video',
  content: videoUrl,
  durationSeconds: 600,
});

const SEED_COURSES: SeedCoursePlan[] = [
  {
    title: 'React for Beginners',
    description: 'Build your first React app: components, state, props and hooks.',
    categoryName: 'Web Development',
    instructorEmail: 'bilal@dflearn.dev',
    difficulty: 'beginner',
    publish: true,
    lessons: [
      TEXT_LESSON('Getting Started', 'Welcome to React', 'React is a JavaScript library for building user interfaces from reusable components.'),
      TEXT_LESSON('Core Concepts', 'Components and Props', 'A component is a reusable piece of UI that receives data through props.'),
      VIDEO_LESSON('Core Concepts', 'Your First Component', 'https://www.youtube.com/watch?v=SqcY0GlETPk'),
      TEXT_LESSON('Hands-On Practice', 'State and Hooks', 'State lets a component remember information, and the useState hook manages it.'),
    ],
  },
  {
    title: 'Node.js API Development',
    description: 'Build REST APIs with Express, validation and MongoDB.',
    categoryName: 'Web Development',
    instructorEmail: 'bilal@dflearn.dev',
    difficulty: 'intermediate',
    publish: true,
    lessons: [
      TEXT_LESSON('Getting Started', 'Setting Up Express', 'Express is a minimal web framework for building servers with Node.js.'),
      VIDEO_LESSON('Core Concepts', 'Routing Basics', 'https://www.youtube.com/watch?v=bkHGJH3tu2c'),
      TEXT_LESSON('Core Concepts', 'Validation with Zod', 'Zod schemas check request bodies before a handler ever runs.'),
      TEXT_LESSON('Hands-On Practice', 'Connecting MongoDB', 'Mongoose maps JavaScript objects to documents stored in MongoDB.'),
      TEXT_LESSON('Hands-On Practice', 'Error Handling', 'A central error handler turns every failure into one consistent JSON response.'),
    ],
  },
  {
    title: 'Python for Data Science',
    description: 'Pandas, NumPy and visualization for real datasets.',
    categoryName: 'Data Science',
    instructorEmail: 'sara@dflearn.dev',
    difficulty: 'beginner',
    publish: true,
    lessons: [
      TEXT_LESSON('Getting Started', 'Python Refresher', 'Lists, dictionaries, and functions are the core of Python data work.'),
      TEXT_LESSON('Core Concepts', 'Pandas DataFrames', 'A DataFrame is a table where each row is a record and each column is a field.'),
      VIDEO_LESSON('Core Concepts', 'Plotting Your First Chart', 'https://www.youtube.com/watch?v=mLs61qDi_ys'),
      TEXT_LESSON('Hands-On Practice', 'Cleaning Messy Data', 'Real data has missing values and wrong types, so always clean it before analysis.'),
    ],
  },
  {
    title: 'UI Design Fundamentals',
    description: 'Layout, color, typography and accessible interfaces.',
    categoryName: 'UI/UX Design',
    instructorEmail: 'sara@dflearn.dev',
    difficulty: 'beginner',
    publish: true,
    lessons: [
      TEXT_LESSON('Getting Started', 'Design Principles', 'Contrast, alignment, repetition, and proximity guide the eye through a layout.'),
      TEXT_LESSON('Core Concepts', 'Color and Type', 'Pick one accent color and pair fonts that each have a clear role.'),
      VIDEO_LESSON('Core Concepts', 'Figma Walkthrough', 'https://www.youtube.com/embed/D56hs0Twfco'),
      TEXT_LESSON('Hands-On Practice', 'Designing for Accessibility', 'Contrast ratios and keyboard support are requirements, not extras.'),
      TEXT_LESSON('Hands-On Practice', 'From Wireframe to Mockup', 'A wireframe fixes the layout first, and the mockup adds the visual details afterward.'),
    ],
  },
  {
    title: 'TypeScript in Practice',
    description: 'Strict types, generics and real-world TypeScript patterns.',
    categoryName: 'Web Development',
    instructorEmail: 'usman@dflearn.dev',
    difficulty: 'intermediate',
    publish: true,
    lessons: [
      TEXT_LESSON('Getting Started', 'Why Types Help', 'Types catch mistakes at compile time instead of at runtime.'),
      TEXT_LESSON('Core Concepts', 'Generics', 'Generics let one function work with many types while staying type-safe.'),
      VIDEO_LESSON('Core Concepts', 'Strict Mode Explained', 'https://www.youtube.com/watch?v=gieEQFIfgYc'),
      TEXT_LESSON('Hands-On Practice', 'Typing API Responses', 'Model each API shape once and reuse it across the whole app.'),
      TEXT_LESSON('Hands-On Practice', 'Utility Types in Action', 'Utility types like Partial and Pick reshape existing types without rewriting them.'),
    ],
  },
  {
    title: 'Flutter Mobile Apps',
    description: 'Cross-platform mobile apps with Flutter and Dart.',
    categoryName: 'Mobile Development',
    instructorEmail: 'usman@dflearn.dev',
    difficulty: 'intermediate',
    publish: true,
    lessons: [
      TEXT_LESSON('Getting Started', 'Dart Basics', 'Dart is the language behind Flutter, with sound null safety built in.'),
      TEXT_LESSON('Core Concepts', 'Widgets', 'Everything in Flutter is a widget, from layout and text to buttons.'),
      VIDEO_LESSON('Core Concepts', 'Your First Screen', 'https://www.youtube.com/watch?v=O-HUz50BqR8'),
      TEXT_LESSON('Hands-On Practice', 'State Management', 'setState works for small apps, while providers scale better as apps grow.'),
      TEXT_LESSON('Hands-On Practice', 'Navigation Between Screens', 'A navigator pushes a new screen onto a stack and pops it to go back.'),
    ],
  },
  {
    title: 'Advanced React Patterns',
    description: 'Compound components, render props and performance tuning.',
    categoryName: 'Web Development',
    instructorEmail: 'bilal@dflearn.dev',
    difficulty: 'advanced',
    publish: false,
    lessons: [
      TEXT_LESSON('Core Concepts', 'Compound Components', 'Compound components share state implicitly through React context.'),
      TEXT_LESSON('Core Concepts', 'Memoization', 'useMemo and useCallback skip work that would only repeat the last render.'),
      TEXT_LESSON('Hands-On Practice', 'Performance Audit', 'The React profiler shows which components render too often and why.'),
    ],
  },
  {
    title: 'Business Analytics Basics',
    description: 'Turn raw numbers into decisions with dashboards and KPIs.',
    categoryName: 'Business',
    instructorEmail: 'sara@dflearn.dev',
    difficulty: 'beginner',
    publish: false,
    lessons: [
      TEXT_LESSON('Getting Started', 'What Is a KPI?', 'A KPI is a number tied to a business goal and tracked over time.'),
      TEXT_LESSON('Core Concepts', 'Dashboards That Work', 'Show the decision first and the chart second.'),
      TEXT_LESSON('Core Concepts', 'Reading Trends', 'Compare each metric with its previous period before calling a change a trend.'),
    ],
  },
];

/** One quiz per course, with a known correct answer per question. */
const SEED_QUIZZES: Record<
  string,
  { title: string; questions: CreateQuestionInput[] }
> = {
  'React for Beginners': {
    title: 'React Basics Check',
    questions: [
      {
        type: 'multiple_choice',
        questionText: 'What does a React component return?',
        options: [{ text: 'A UI element' }, { text: 'A database row' }, { text: 'A CSS file' }],
        correctOptionIndex: 0,
        points: 1,
        explanation: 'Components return UI elements that React renders.',
      },
      {
        type: 'true_false',
        questionText: 'Props flow from parent components to child components.',
        correctBoolean: true,
        points: 1,
      },
      {
        type: 'short_answer',
        questionText: 'Which hook manages component state?',
        correctAnswerText: 'useState',
        points: 1,
      },
    ],
  },
  'Node.js API Development': {
    title: 'API Basics Check',
    questions: [
      {
        type: 'multiple_choice',
        questionText: 'Which framework is used to build the API?',
        options: [{ text: 'Express' }, { text: 'Django' }, { text: 'Laravel' }],
        correctOptionIndex: 0,
        points: 1,
      },
      {
        type: 'true_false',
        questionText: 'Validation should run before the handler logic.',
        correctBoolean: true,
        points: 1,
      },
      {
        type: 'short_answer',
        questionText: 'Which library maps objects to MongoDB documents?',
        correctAnswerText: 'Mongoose',
        points: 1,
      },
    ],
  },
  'Python for Data Science': {
    title: 'Data Basics Check',
    questions: [
      {
        type: 'multiple_choice',
        questionText: 'Which library provides DataFrames?',
        options: [{ text: 'Pandas' }, { text: 'NumPy' }, { text: 'Requests' }],
        correctOptionIndex: 0,
        points: 1,
      },
      {
        type: 'true_false',
        questionText: 'Missing values should be handled before analysis.',
        correctBoolean: true,
        points: 1,
      },
      {
        type: 'short_answer',
        questionText: 'Which Python structure maps keys to values?',
        correctAnswerText: 'dict',
        acceptedKeywords: ['dictionary'],
        points: 1,
      },
    ],
  },
  'TypeScript in Practice': {
    title: 'TypeScript Basics Check',
    questions: [
      {
        type: 'multiple_choice',
        questionText: 'What does strict mode add?',
        options: [{ text: 'Stricter type checks' }, { text: 'Faster runtime' }, { text: 'Smaller bundles' }],
        correctOptionIndex: 0,
        points: 1,
      },
      {
        type: 'true_false',
        questionText: 'Generics let code work with many types safely.',
        correctBoolean: true,
        points: 1,
      },
      {
        type: 'short_answer',
        questionText: 'Which keyword declares a type alias?',
        correctAnswerText: 'type',
        points: 1,
      },
    ],
  },
};

interface EnrollmentPlan {
  studentEmail: string;
  courseTitle: string;
  /** Lesson indexes (0-based, curriculum order) to mark completed. */
  completedLessonIndexes: number[];
}

const SEED_ENROLLMENTS: EnrollmentPlan[] = [
  { studentEmail: 'danish@dflearn.dev', courseTitle: 'React for Beginners', completedLessonIndexes: [0, 1, 2, 3] },
  { studentEmail: 'danish@dflearn.dev', courseTitle: 'Node.js API Development', completedLessonIndexes: [0] },
  { studentEmail: 'hassan@dflearn.dev', courseTitle: 'React for Beginners', completedLessonIndexes: [0, 1, 2, 3] },
  { studentEmail: 'fatima@dflearn.dev', courseTitle: 'Node.js API Development', completedLessonIndexes: [0, 1] },
  { studentEmail: 'ali@dflearn.dev', courseTitle: 'Python for Data Science', completedLessonIndexes: [0] },
  { studentEmail: 'zainab@dflearn.dev', courseTitle: 'Python for Data Science', completedLessonIndexes: [0, 1, 2, 3] },
  { studentEmail: 'omar@dflearn.dev', courseTitle: 'TypeScript in Practice', completedLessonIndexes: [] },
  { studentEmail: 'maryam@dflearn.dev', courseTitle: 'TypeScript in Practice', completedLessonIndexes: [] },
  { studentEmail: 'maryam@dflearn.dev', courseTitle: 'Flutter Mobile Apps', completedLessonIndexes: [] },
  { studentEmail: 'ahmed@dflearn.dev', courseTitle: 'Flutter Mobile Apps', completedLessonIndexes: [] },
  { studentEmail: 'sana@dflearn.dev', courseTitle: 'React for Beginners', completedLessonIndexes: [] },
  { studentEmail: 'hamza@dflearn.dev', courseTitle: 'Node.js API Development', completedLessonIndexes: [] },
];

interface AttemptPlan {
  studentEmail: string;
  courseTitle: string;
  /** Question indexes (0-based, creation order) to answer correctly. */
  correctQuestionIndexes: number[];
}

const SEED_ATTEMPTS: AttemptPlan[] = [
  { studentEmail: 'danish@dflearn.dev', courseTitle: 'React for Beginners', correctQuestionIndexes: [0, 1, 2] },
  { studentEmail: 'hassan@dflearn.dev', courseTitle: 'React for Beginners', correctQuestionIndexes: [0] },
  { studentEmail: 'zainab@dflearn.dev', courseTitle: 'Python for Data Science', correctQuestionIndexes: [0, 1, 2] },
  { studentEmail: 'fatima@dflearn.dev', courseTitle: 'Node.js API Development', correctQuestionIndexes: [0, 1] },
];

/** The correct answer for a seeded question, in display space (no shuffling in seed quizzes). */
function correctAnswerForQuestion(question: CreateQuestionInput): AnswerValue {
  if (question.type === 'multiple_choice') {
    return question.correctOptionIndex;
  }
  if (question.type === 'multiple_select') {
    return [...question.correctOptionIndexes];
  }
  if (question.type === 'true_false') {
    return question.correctBoolean;
  }
  return question.correctAnswerText ?? '';
}

/** A wrong answer for a seeded question (used for the failed attempts). */
function wrongAnswerForQuestion(question: CreateQuestionInput): AnswerValue {
  if (question.type === 'multiple_choice') {
    const wrongIndex = question.correctOptionIndex === 0 ? 1 : 0;
    return wrongIndex;
  }
  if (question.type === 'multiple_select') {
    return [];
  }
  if (question.type === 'true_false') {
    return !question.correctBoolean;
  }
  return 'definitely not the answer';
}

export interface SeedOptions {
  /** Drops the whole database first (dev only). Without it, an existing seed is skipped. */
  reset?: boolean;
}

/**
 * Runs the seed against the already-connected database. Returns the
 * counts created. Refuses in production; refuses to double-seed
 * unless `reset` is passed.
 */
export async function runSeed(options: SeedOptions = {}): Promise<SeedSummary> {
  if (env.NODE_ENV === 'production') {
    throw new Error('Seeding is refused in production — seed data is for development only');
  }
  if (options.reset === true) {
    await mongoose.connection.db?.dropDatabase();
    logger.info('Seed reset: database dropped');
  }
  const existingAdmin = await UserModel.findOne({ email: SEED_ADMIN_EMAIL }).exec();
  if (existingAdmin !== null) {
    logger.info('Seed data already exists — skipping (run with --reset to reseed)');
    return {
      alreadySeeded: true,
      users: 0,
      categories: 0,
      courses: 0,
      publishedCourses: 0,
      enrollments: 0,
      completedEnrollments: 0,
      certificates: 0,
      quizzes: 0,
      attempts: 0,
      notifications: 0,
    };
  }

  const passwordHash = await hashPassword(SEED_PASSWORD);
  const userIdByEmail = new Map<string, string>();
  for (const seedUser of SEED_USERS) {
    const user = new UserModel({
      name: seedUser.name,
      email: seedUser.email,
      passwordHash,
      role: seedUser.role,
      emailVerified: true,
      status: 'active',
    });
    await user.save();
    userIdByEmail.set(seedUser.email, user.id as string);
  }
  const adminId = userIdByEmail.get(SEED_ADMIN_EMAIL) as string;

  const categoryIdByName = new Map<string, string>();
  for (const seedCategory of SEED_CATEGORIES) {
    const category = await createCategory(seedCategory);
    categoryIdByName.set(seedCategory.name, category.id);
  }

  const courseIdByTitle = new Map<string, string>();
  const lessonIdsByCourseTitle = new Map<string, string[]>();
  let publishedCourseCount = 0;
  for (const seedCourse of SEED_COURSES) {
    const instructorId = userIdByEmail.get(seedCourse.instructorEmail) as string;
    const categoryId = categoryIdByName.get(seedCourse.categoryName) as string;
    const courseInput: CreateCourseInput = {
      title: seedCourse.title,
      description: seedCourse.description,
      categoryId,
      difficulty: seedCourse.difficulty,
      language: 'en',
      learningObjectives: [`Learn ${seedCourse.title}`],
      prerequisites: [],
      tags: [seedCourse.categoryName.toLowerCase()],
      price: 0,
    };
    const course = await createCourse(instructorId, courseInput);
    const instructorViewer = { id: instructorId, role: 'instructor' as const };
    const sectionIdByTitle = new Map<string, string>();
    const lessonIds: string[] = [];
    for (const lessonPlan of seedCourse.lessons) {
      let sectionId = sectionIdByTitle.get(lessonPlan.sectionTitle);
      if (sectionId === undefined) {
        const section = await createSection(course.id, instructorViewer, {
          title: lessonPlan.sectionTitle,
        });
        sectionId = section.id;
        sectionIdByTitle.set(lessonPlan.sectionTitle, sectionId);
      }
      const lesson = await createLesson(sectionId, instructorViewer, {
        title: lessonPlan.title,
        description: `${lessonPlan.title} — ${seedCourse.title}`,
        type: lessonPlan.type,
        content: lessonPlan.content,
        durationSeconds: lessonPlan.durationSeconds,
      });
      lessonIds.push(lesson.id);
    }
    if (seedCourse.publish) {
      await transitionCourse(course.id, instructorViewer, 'submitted');
      await transitionCourse(course.id, { id: adminId, role: 'admin' }, 'approved');
      await transitionCourse(course.id, instructorViewer, 'published');
      publishedCourseCount += 1;
    }
    courseIdByTitle.set(seedCourse.title, course.id);
    lessonIdsByCourseTitle.set(seedCourse.title, lessonIds);
  }

  let quizCount = 0;
  for (const [courseTitle, quizPlan] of Object.entries(SEED_QUIZZES)) {
    const courseId = courseIdByTitle.get(courseTitle) as string;
    const instructorEmail = SEED_COURSES.find(
      (course) => course.title === courseTitle,
    )?.instructorEmail as string;
    const instructorId = userIdByEmail.get(instructorEmail) as string;
    const instructorViewer = { id: instructorId, role: 'instructor' as const };
    const quiz = await createQuiz(courseId, instructorViewer, {
      title: quizPlan.title,
      passingScorePercent: 70,
      shuffleQuestions: false,
      shuffleAnswers: false,
    });
    for (const question of quizPlan.questions) {
      await createQuestion(quiz.id, instructorViewer, question);
    }
    await publishQuiz(quiz.id, instructorViewer);
    quizCount += 1;
  }

  let completedEnrollmentCount = 0;
  for (const enrollmentPlan of SEED_ENROLLMENTS) {
    const studentId = userIdByEmail.get(enrollmentPlan.studentEmail) as string;
    const courseId = courseIdByTitle.get(enrollmentPlan.courseTitle) as string;
    const lessonIds = lessonIdsByCourseTitle.get(enrollmentPlan.courseTitle) as string[];
    await enrollInCourse(studentId, courseId);
    for (const lessonIndex of enrollmentPlan.completedLessonIndexes) {
      const lessonId = lessonIds[lessonIndex];
      if (lessonId === undefined) {
        continue;
      }
      await updateLessonProgress(courseId, lessonId, studentId, { status: 'completed' });
    }
    if (enrollmentPlan.completedLessonIndexes.length === lessonIds.length) {
      completedEnrollmentCount += 1;
    }
  }

  let attemptCount = 0;
  for (const attemptPlan of SEED_ATTEMPTS) {
    const studentId = userIdByEmail.get(attemptPlan.studentEmail) as string;
    const courseId = courseIdByTitle.get(attemptPlan.courseTitle) as string;
    const quizPlan = SEED_QUIZZES[attemptPlan.courseTitle];
    if (quizPlan === undefined) {
      continue;
    }
    const quiz = await QuizModel.findOne({ course: courseId, title: quizPlan.title }).exec();
    if (quiz === null) {
      continue;
    }
    const attempt = await startAttempt(quiz.id as string, studentId);
    const answers = attempt.questions.map((presentedQuestion, questionIndex) => {
      const sourceQuestion = quizPlan.questions[questionIndex];
      if (sourceQuestion === undefined) {
        throw new Error('Seed quiz questions are out of sync with the attempt');
      }
      const selectedAnswer = attemptPlan.correctQuestionIndexes.includes(questionIndex)
        ? correctAnswerForQuestion(sourceQuestion)
        : wrongAnswerForQuestion(sourceQuestion);
      return { questionId: presentedQuestion.id, selectedAnswer };
    });
    await submitAttempt(attempt.id, studentId, { answers });
    attemptCount += 1;
  }

  const summary: SeedSummary = {
    alreadySeeded: false,
    users: SEED_USERS.length,
    categories: SEED_CATEGORIES.length,
    courses: SEED_COURSES.length,
    publishedCourses: publishedCourseCount,
    enrollments: SEED_ENROLLMENTS.length,
    completedEnrollments: completedEnrollmentCount,
    certificates: await CertificateModel.countDocuments({}).exec(),
    quizzes: quizCount,
    attempts: attemptCount,
    notifications: await NotificationModel.countDocuments({}).exec(),
  };
  logger.info({ summary }, 'Seed data created');
  return summary;
}

/**
 * CLI entry point (`npm run seed`, optionally `--reset`). Connects,
 * seeds, disconnects. Refuses in production (see runSeed).
 */
async function main(): Promise<void> {
  const reset = process.argv.includes('--reset');
  try {
    await connectDatabase(env.MONGODB_URI);
    const summary = await runSeed({ reset });
    // A reset drops the whole database, which destroys its indexes;
    // recreate them so search and unique constraints work immediately.
    await ensureDatabaseIndexes();
    if (summary.alreadySeeded) {
      logger.info('Seed skipped — data already exists. Use --reset to reseed.');
    } else {
      logger.info(
        {
          users: summary.users,
          courses: summary.courses,
          enrollments: summary.enrollments,
          certificates: summary.certificates,
          attempts: summary.attempts,
          notifications: summary.notifications,
        },
        'Seed complete',
      );
    }
  } catch (error) {
    logger.error({ error }, 'Seed failed');
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

// Runs only when invoked directly (`npm run seed`), never on import.
if (require.main === module) {
  void main();
}
