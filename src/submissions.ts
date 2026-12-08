import * as path from "node:path";
import type { ConfigData, PersonalizedQuestionsData } from "./types";

export interface StudentQuiz {
  student: string;
  questions: PersonalizedQuestionsData[];
}

export function singleStudentName(config: ConfigData): string | undefined {
  return typeof config.studentName === "string" ? config.studentName.trim() || undefined : undefined;
}

export function submissionRootPath(config: ConfigData): string {
  return path.posix.normalize((config.submissionRoot || ".").replace(/\\/g, "/")).replace(/\/$/, "") || "/";
}

export function resolveStudent(filePath: string, config: ConfigData): string | undefined {
  const source = path.posix.normalize(filePath.replace(/\\/g, "/"));
  const root = submissionRootPath(config);
  if ([source, root].some((value) =>
    value === ".." || value.startsWith("../") || value.startsWith("/") || /^[A-Za-z]:/.test(value)
  )) { return undefined; }

  const singleStudent = singleStudentName(config);
  if (singleStudent) { return singleStudent; }

  const relative = path.posix.relative(root, source);
  const [student, file] = relative.split("/");
  return student !== ".." && file ? student : undefined;
}

export function groupQuizQuestions(
  questions: readonly PersonalizedQuestionsData[],
  config: ConfigData,
): StudentQuiz[] {
  const groups = new Map<string, StudentQuiz>();
  for (const question of questions) {
    if (question.excludeFromQuiz) { continue; }
    const student = resolveStudent(question.filePath, config);
    if (!student) {
      throw new Error(`Cannot identify the student for "${question.filePath}". Check submissionRoot or set studentName for a single submission in gvQLC.config.json.`);
    }
    let quiz = groups.get(student);
    if (!quiz) {
      quiz = { student, questions: [] };
      groups.set(student, quiz);
    }
    quiz.questions.push(question);
  }
  return Array.from(groups.values());
}
