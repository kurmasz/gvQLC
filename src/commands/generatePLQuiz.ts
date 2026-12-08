/************************************************************************************
 *
 * generatePLQuiz.ts
 *
 * The generatePLQuiz command.
 *
 * (C) 2025 Benedict Osei Sefa and Zachary Kurmas
 * *********************************************************************************/

import * as path from "path";
import * as vscode from "vscode";
import * as fs from "fs";

import { randomUUID } from "crypto";

import { state, config as getConfig, workspaceRoot } from "../gvQLC";

import * as Util from "../utilities";
import { groupQuizQuestions, resolveStudent, type StudentQuiz } from "../submissions";
import type { PersonalizedQuestionsData } from "../types";
import { openConfigFileEditTab } from "../configFile";

function exportUuid(infoPath: string): string {
  if (!fs.existsSync(infoPath)) {
    return randomUUID();
  }
  const { uuid } = JSON.parse(fs.readFileSync(infoPath, "utf8"));
  if (typeof uuid !== "string" || !uuid) {
    throw new Error(`Missing UUID in ${infoPath}.`);
  }
  return uuid;
}

function removeInstructorCopy(assessmentPath: string, questionPath: string, questionId: string) {
  const infoPath = path.join(assessmentPath, "infoAssessment.json");
  if (!fs.existsSync(infoPath)) {
    return;
  }
  const assessment = JSON.parse(fs.readFileSync(infoPath, "utf8"));
  if (assessment.zones?.length !== 1 || assessment.zones[0]?.questions?.length !== 1 ||
      assessment.zones[0].questions[0].id !== questionId) {
    return;
  }

  for (const [folder, files] of [
    [assessmentPath, ["infoAssessment.json"]],
    [questionPath, ["info.json", "question.html"]],
  ] as const) {
    if (fs.existsSync(folder) && fs.readdirSync(folder).some(file => !(files as readonly string[]).includes(file))) {
      throw new Error(`The instructor copy contains additional files in ${folder}. Move them before removing the copy.`);
    }
  }

  if (fs.existsSync(questionPath)) {
    fs.rmSync(path.join(questionPath, "info.json"), { force: true });
    fs.rmSync(path.join(questionPath, "question.html"), { force: true });
    fs.rmdirSync(questionPath);
    const parent = path.dirname(questionPath);
    if (fs.readdirSync(parent).length === 0) {
      fs.rmdirSync(parent);
    }
  }
  fs.unlinkSync(infoPath);
  fs.rmdirSync(assessmentPath);
}

export const generatePLQuizCommand = vscode.commands.registerCommand(
  "gvqlc.generatePLQuiz",
  async () => {
    // This should verify that a workspace is open and return if not.
    if (!Util.loadPersistedData()) {
      return false;
    }
    // It is important that the question length be tested before
    // accessing the config file. That way we don't create a config
    // file unless there are existing questions.
    if (!state.personalizedQuestionsData.some((question) => !question.excludeFromQuiz)) {
      vscode.window.showErrorMessage(
        "No personalized questions available to generate the quiz!"
      );
      return;
    }

    // Calling getConfig() and openConfigFile()
    // here is safe because we have already verified that
    // there is a workspace open.
    const config = await getConfig(true);
    if (!config.pl_ready) {
      vscode.window.showErrorMessage("Config file has not been customized.");

      // TODO: Add test to verify that window is opened in a different column
      openConfigFileEditTab();
      return;
    }

    const requiredFields = [
      "title", "topic", "pl_root", "pl_question_root", "pl_assessment_root",
      "pl_quiz_folder", "set", "number",
    ];
    for (const field of requiredFields) {
      const value = config[field];
      if (typeof value !== "string" || !value.trim()) {
        vscode.window.showErrorMessage(`Missing required field in config: ${field}`);
        return;
      }
    }

    const assessmentType = config.pl_assessment_type ?? "Exam";
    const points = config.points_per_question;
    if ((assessmentType !== "Exam" && assessmentType !== "Homework") ||
        typeof points !== "number" || !Number.isFinite(points) || points < 0) {
      vscode.window.showErrorMessage("Choose Exam or Homework for pl_assessment_type and a nonnegative points_per_question.");
      return;
    }

    const courseRoot = path.resolve(workspaceRoot().uri.fsPath, config.pl_root);
    const assessmentRoot = config.pl_assessment_root.replace(/\\/g, "/");
    const questionRoot = config.pl_question_root.replace(/\\/g, "/");
    const quizFolder = config.pl_quiz_folder;
    const safeSegments = (value: string) => value.split("/").every((segment) =>
      segment && segment !== "." && segment !== ".." && !/[:\\]/.test(segment)
    );
    if (!safeSegments(questionRoot) || questionRoot.startsWith("@") || !safeSegments(quizFolder) ||
        !safeSegments(assessmentRoot) || !/^courseInstances\/.+\/assessments$/.test(assessmentRoot) ||
        !fs.existsSync(path.join(courseRoot, "infoCourse.json")) ||
        !fs.existsSync(path.join(courseRoot, path.dirname(assessmentRoot), "infoCourseInstance.json"))) {
      vscode.window.showErrorMessage("Choose an existing PrairieLearn course and course instance assessments folder, and use relative question and quiz folders.");
      return;
    }

    let quizzes: (StudentQuiz & { uid: string })[];
    try {
      const mapping = config.studentNameMapping;
      quizzes = groupQuizQuestions(state.personalizedQuestionsData, config).map(quiz => {
        const uid = mapping && Object.hasOwn(mapping, quiz.student) ? mapping[quiz.student] : quiz.student;
        if (typeof uid !== "string" || !uid.trim()) {
          throw new Error(`Set a valid PrairieLearn UID for "${quiz.student}" in studentNameMapping.`);
        }
        return { ...quiz, uid: uid.trim() };
      });
    } catch (error) {
      vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
      return;
    }
    const includeInstructor = config.pl_include_instructor !== false;
    if (quizzes.some(({ student }) => !safeSegments(student) || student.includes("/") ||
      (includeInstructor && student.toLowerCase() === "instructor"))) {
      vscode.window.showErrorMessage("Submission names must be single folder names. The instructor folder is reserved when the instructor copy is enabled.");
      return;
    }

    // PrairieLearn reads access dates as wall-clock times in the course instance timezone.
    const date = (value: unknown) => {
      if (value === undefined || value === null || value === "") { return undefined; }
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?$/.test(value)) {
        throw new Error("Use course-local date and time (YYYY-MM-DDTHH:mm:ss) for PrairieLearn access dates.");
      }
      const iso = value.replace(" ", "T");
      const parsed = new Date(`${iso}Z`);
      if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 19) !== iso.slice(0, 19)) {
        throw new Error(`Invalid PrairieLearn access date: ${value}`);
      }
      return iso;
    };

    let startDate: string | undefined;
    let endDate: string | undefined;
    let reviewEndDate: string | undefined;
    let startOfReview: string | undefined;
    try {
      startDate = date(config.startDate);
      endDate = date(config.endDate);
      reviewEndDate = date(config.reviewEndDate);
      if (startDate && endDate && startDate.slice(0, 19) > endDate.slice(0, 19)) {
        throw new Error("The access window ends before it starts.");
      }
      if (reviewEndDate) {
        if (!startDate || !Number.isInteger(config.daysForGrading) || config.daysForGrading < 0) {
          throw new Error("A review window requires startDate and nonnegative daysForGrading.");
        }
        startOfReview = new Date(
          new Date(`${startDate}Z`).getTime() + config.daysForGrading * 86400000
        ).toISOString().slice(0, -1);
        if (startOfReview.slice(0, 19) > reviewEndDate.slice(0, 19)) {
          throw new Error("The review window ends before it starts.");
        }
      }
      if (assessmentType === "Exam" && config.timeLimitMin !== null && config.timeLimitMin !== undefined &&
          (!Number.isInteger(config.timeLimitMin) || config.timeLimitMin < 0)) {
        throw new Error("timeLimitMin must be a nonnegative whole number.");
      }
    } catch (error) {
      vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
      return;
    }

    const language = typeof config.language === "string" && config.language.trim()
      ? ` language="${Util.escapeHtmlAttr(config.language.trim())}"` : "";
    // Construct paths
    const questionsFolderPath = path.join(
      courseRoot,
      "questions",
      questionRoot,
      quizFolder
    );
    const assessmentFolderPath = path.join(
      courseRoot,
      assessmentRoot,
      quizFolder
    );
    const instructorFolderPath = path.join(questionsFolderPath, "instructor");
    const instructorAssessmentPath = path.join(
      assessmentFolderPath,
      "instructor"
    );
    const instructorQuestionFolderPath = path.join(instructorFolderPath, "combined_questions");
    const instructorQuestionId = `${questionRoot}/${quizFolder}/instructor/combined_questions`;
    if (!includeInstructor) {
      try {
        removeInstructorCopy(instructorAssessmentPath, instructorQuestionFolderPath, instructorQuestionId);
      } catch (error) {
        vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
        return;
      }
    }

    // Ensure directories exist
    [
      questionsFolderPath,
      assessmentFolderPath,
      ...(includeInstructor ? [instructorFolderPath, instructorAssessmentPath] : []),
    ].forEach((folder) => {
      if (!fs.existsSync(folder)) {
        fs.mkdirSync(folder, { recursive: true });
      }
    });

    // Keep question numbers when an earlier question is excluded.
    const nextNumber = new Map<string, number>();
    const questionNumbers = new Map<PersonalizedQuestionsData, number>();
    for (const question of state.personalizedQuestionsData) {
      const student = resolveStudent(question.filePath, config);
      if (student) {
        const number = (nextNumber.get(student) ?? 0) + 1;
        nextNumber.set(student, number);
        questionNumbers.set(question, number);
      }
    }

    for (const { student: studentName, questions, uid } of quizzes) {
      const folders = questions.map(question => `question${questionNumbers.get(question)}`);
      // Create the student's question folder
      const studentQuestionFolderPath = path.join(
        questionsFolderPath,
        studentName
      );
      if (!fs.existsSync(studentQuestionFolderPath)) {
        fs.mkdirSync(studentQuestionFolderPath, { recursive: true });
      }

      // Generate question.html and info.json for each question
      for (const [index, question] of questions.entries()) {
        const questionFolderPath = path.join(
          studentQuestionFolderPath,
          folders[index]
        );
        if (!fs.existsSync(questionFolderPath)) {
          fs.mkdirSync(questionFolderPath, { recursive: true });
        }

        // Create question.html with proper PL structure
        const questionHTMLContent = `
<pl-question-panel>
<markdown>
${question.text || "No question text provided"}
</markdown>
    ${
      question.highlightedCode
        ? `<pl-code${language}>\n${Util.escapeHtmlAttr(
            question.highlightedCode
          )}\n</pl-code>`
        : ""
    }
</pl-question-panel>`;

        fs.writeFileSync(
          path.join(questionFolderPath, "question.html"),
          questionHTMLContent
        );

        // Create info.json
        fs.writeFileSync(
          path.join(questionFolderPath, "info.json"),
          JSON.stringify(
            {
              uuid: exportUuid(path.join(questionFolderPath, "info.json")),
              type: "v3",
              gradingMethod: "Manual",
              title: `${config.title} Q${index + 1}`,
              topic: config.topic,
            },
            null,
            2
          )
        );
      }

      // Create the student's assessment folder
      const studentAssessmentFolderPath = path.join(
        assessmentFolderPath,
        studentName
      );
      if (!fs.existsSync(studentAssessmentFolderPath)) {
        fs.mkdirSync(studentAssessmentFolderPath, { recursive: true });
      }

      // Generate infoAssessment.json for student
      const infoAssessmentContent = {
        uuid: exportUuid(path.join(studentAssessmentFolderPath, "infoAssessment.json")),
        type: assessmentType,
        title: config.title,
        set: config.set,
        number: config.number,
        allowAccess: [
          {
            mode: "Public",
            uids: [uid],
            credit: 100,
            startDate,
            endDate,
            ...(assessmentType === "Exam" && {
              timeLimitMin: config.timeLimitMin ?? undefined,
              password: config.password || undefined,
            }),
          },
          ...(reviewEndDate ? [{
            mode: "Public",
            uids: [uid],
            credit: 0,
            startDate: startOfReview,
            endDate: reviewEndDate,
            active: false,
          }] : []),
        ],
        zones: [
          {
            questions: folders.map(folder => ({
              id: `${questionRoot}/${quizFolder}/${studentName}/${folder}`,
              points,
            })),
          },
        ],
      };

      fs.writeFileSync(
        path.join(studentAssessmentFolderPath, "infoAssessment.json"),
        JSON.stringify(infoAssessmentContent, null, 2)
      );
    }

    if (!includeInstructor) {
      vscode.window.showInformationMessage("Successfully generated PrairieLearn Quiz.");
      return;
    }

    // Generate combined question file for instructor
    if (!fs.existsSync(instructorQuestionFolderPath)) {
      fs.mkdirSync(instructorQuestionFolderPath, { recursive: true });
    }

    // Create combined question.html with proper PL structure
    let combinedHTMLContent = `<pl-question-panel>
<markdown>
# ${config.title} - All Student Questions
<hr><br>
</markdown>
</pl-question-panel>`;

    // Add each student's questions
    for (const { student: studentName, questions } of quizzes) {
      combinedHTMLContent += `
<pl-question-panel>
<markdown>
## Student: ${studentName}
</markdown>
</pl-question-panel>`;

      questions.forEach((question, index) => {
        // Extract the code blocks and question text
        const questionText = question.text || "No question text provided";
        const codeBlock = question.highlightedCode
          ? `<pl-code${language}>\n${Util.escapeHtmlAttr(
              question.highlightedCode
            )}\n</pl-code>`
          : "";

        combinedHTMLContent += `
<pl-question-panel>
<markdown>
### Question ${index + 1}
${questionText}
</markdown>
    ${codeBlock}
</pl-question-panel>
<br><hr><br>
`;
      });
    }

    // Write the combined question file
    fs.writeFileSync(
      path.join(instructorQuestionFolderPath, "question.html"),
      combinedHTMLContent
    );

    // Write instructor info.json
    fs.writeFileSync(
      path.join(instructorQuestionFolderPath, "info.json"),
      JSON.stringify(
        {
          uuid: exportUuid(path.join(instructorQuestionFolderPath, "info.json")),
          gradingMethod: "Manual",
          type: "v3",
          title: `${config.title} - All Questions`,
          topic: config.topic,
        },
        null,
        2
      )
    );

    // Generate instructor assessment file
    const instructorInfoAssessmentContent = {
      uuid: exportUuid(path.join(instructorAssessmentPath, "infoAssessment.json")),
      type: "Exam",
      title: `${config.title} (Instructor View)`,
      set: config.set,
      number: config.number,
      allowAccess: [],
      zones: [
        {
          title: "Combined Questions",
          questions: [
            {
              id: instructorQuestionId,
              points: 0,
              description: "All student questions combined",
            },
          ],
        },
      ],
    };

    fs.writeFileSync(
      path.join(instructorAssessmentPath, "infoAssessment.json"),
      JSON.stringify(instructorInfoAssessmentContent, null, 2)
    );

    vscode.window.showInformationMessage(
      "Successfully generated PrairieLearn Quiz."
    );

    /*
    vscode.window.showInformationMessage(
      `Successfully generated personalized quiz!\n\n` +
        `Student questions: ${questionsFolderPath}\n` +
        `Student assessments: ${assessmentFolderPath}\n` +
        `Instructor combined view: ${instructorQuestionFolderPath}\n` +
        `Instructor assessment: ${instructorAssessmentPath}`,
      { modal: true }
    );
    */
  }
);
