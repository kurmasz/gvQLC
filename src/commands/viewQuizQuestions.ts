/************************************************************************************
 * 
 * viewQuizQuestions.ts
 * 
 * The viewQuizQuestions command.
 * 
 * (C) 2025 Benedict Osei Sefa and Zachary Kurmas
 * *********************************************************************************/

import * as vscode from 'vscode';

import * as gvQLC from '../gvQLC';
const state = gvQLC.state;

import { resolveStudent } from '../submissions';
import * as Util from '../utilities';
import { webviewStyles } from '../webviewStyles';
import { PersonalizedQuestionsData } from '../types';
import { logToFile } from '../fileLogger';


export const viewQuizQuestionsCommand = vscode.commands.registerCommand('gvqlc.viewQuizQuestions', async () => {

    // Also displays error if persisted data cannot be loaded.
    if (!Util.loadPersistedData()) {
        console.log('Could not load data');
        return false;
    }

    if (state.personalizedQuestionsData.length === 0) {
        vscode.window.showInformationMessage('No personalized questions added yet!');
        return;
    }

    const config = await gvQLC.config(true);
    const allStudentsPromise = Util.getAllStudentNames(config).catch(() => {
        vscode.window.showWarningMessage('Could not list submissions. Check submissionRoot in gvQLC.config.json.');
        return [];
    });

    const questionsByStudent: Record<string, PersonalizedQuestionsData[]> = Object.create(null);
    const studentNameFor = (question: PersonalizedQuestionsData) => resolveStudent(question.filePath, config) ?? "(Unassigned)";
    for (const question of state.personalizedQuestionsData) {
        const studentName = studentNameFor(question);
        if (!questionsByStudent[studentName]) {
            questionsByStudent[studentName] = [];
        }
        questionsByStudent[studentName].push(question);
    }

    const questionCounts = () => {
        const counts = new Map<string, number>();
        const frequencies = new Map<number, number>();
        for (const [student, questions] of Object.entries(questionsByStudent)) {
            const count = questions.filter(question => !question.excludeFromQuiz).length;
            counts.set(student, count);
            if (count) {
                frequencies.set(count, (frequencies.get(count) ?? 0) + 1);
            }
        }

        let target = 0;
        let highestFrequency = 0;
        for (const [count, frequency] of frequencies) {
            if (frequency > highestFrequency || (frequency === highestFrequency && count > target)) {
                target = count;
                highestFrequency = frequency;
            }
        }
        if (typeof config.targetQuestionCount === 'number' && config.targetQuestionCount > 0) {
            target = config.targetQuestionCount;
        }
        return (student: string) => {
            const count = counts.get(student) ?? 0;
            return { count, color: Util.chooseQuestionColor(count, target) };
        };
    };
    const initialCount = questionCounts();

    const questionLabels: Record<string, string> = {};
    const studentNumbers: Record<string, number> = {};

    let studentCounter = 1;
    let questionIndex = 0;
    const sortedStudentNames = Object.keys(questionsByStudent).sort();

    for (const studentName of sortedStudentNames) {
        studentNumbers[studentName] = studentCounter;
        const questions = questionsByStudent[studentName];
        questions.forEach((_, qIndex) => {
            const startingCode = 'a'.charCodeAt(0);
            const questionLabel = `${studentCounter}${String.fromCharCode(startingCode + qIndex)}`;
            questionLabels[questionIndex] = questionLabel;
            questionIndex++;
        });
        studentCounter++;
    }

    const reorderedQuestions: PersonalizedQuestionsData[] = [];
    for (const studentName of sortedStudentNames) {
        reorderedQuestions.push(...questionsByStudent[studentName]);
    }

    const allStudents = [...new Set([...sortedStudentNames, ...await allStudentsPromise])].sort();
    const buildSummaryTable = () => {
        const summaryRows = allStudents.map(student => {
            const { count, color } = initialCount(student);
            const displayName = Util.escapeHtmlAttr(student);
            return `
              <tr style="background-color: ${color}">
                  <td>${displayName}</td>
                  <td>${count}</td>
                  <td>${count > 0 ? '✓' : '✗'}</td>
              </tr>
          `;
        }).join('');

        return `
          <div id="summaryTableContainer" style="display: none; max-height: 300px; overflow-y: auto; margin-top: 20px;">
              <h2>Student Question Summary</h2>
              <table style="width: 100%; border-collapse: collapse;">
                  <thead>
                      <tr>
                          <th>Student Name</th>
                          <th>Included Questions</th>
                          <th>Has Questions</th>
                      </tr>
                  </thead>
                  <tbody>
                      ${summaryRows}
                  </tbody>
              </table>
          </div>
      `;
    };

    const truncateCharacters = (text: string, charLimit: number) => {
        return text.length > charLimit ? text.slice(0, charLimit) + '...' : text;
    };

    const questionsTable = reorderedQuestions.map((question, index) => {
        const studentName = studentNameFor(question);
        const { color: labelColor } = initialCount(studentName);
        const filePathParts = question.filePath.split('/');
        let shortenedFilePath = filePathParts.length > 2
            ? `.../${filePathParts.slice(-3).join('/')}`
            : question.filePath;
        shortenedFilePath = truncateCharacters(shortenedFilePath, 30);

        const escapeHtmlAttr = (str: string) => {
            return String(str)
                .replace(/&/g, '&amp;')  // must go first
                .replace(/"/g, '&quot;') // double quotes
                .replace(/'/g, '&#39;')  // single quotes
                .replace(/</g, '&lt;')   // optional
                .replace(/>/g, '&gt;');  // optional
        };

        const highlightedCode = escapeHtmlAttr(question.highlightedCode);

        return `
          <tr id="row-${index}" data-index="${index}" data-label="${questionLabels[index]}" data-file="${shortenedFilePath}" data-code="${highlightedCode || 'No highlighted code'}" data-question="${question.text || 'No question'}">
              <td style="background-color: ${labelColor}">${questionLabels[index]}</td>
              <td title="${question.filePath}">${shortenedFilePath}</td>
              <td>
                  <textarea class="code-area" id="code-${index}">${highlightedCode || 'No highlighted code'}</textarea>
              </td>
              <td>
                  <textarea class="question-area" id="question-${index}">${question.text || 'No question'}</textarea>
              </td>
              <td>
                  <button onclick="saveChanges(${index})">Save</button>
                  <button onclick="revertChanges(${index})" class="secondary">Revert</button>
                  <button onclick="editQuestion(${index})" class="secondary">Edit</button>
                  <button onclick="copyQuestionText(${index})" class="secondary">Copy</button>
                  <br>
                  <input type="checkbox" id="exclude-${index}" ${question.excludeFromQuiz ? 'checked' : ''} onchange="toggleExclude(${index})">
                  <label for="exclude-${index}">Exclude from Quiz</label>
              </td>
          </tr>
      `;
    }).join('');

    // Create a Webview Panel for viewing personalized questions
    const panel: vscode.WebviewPanel = vscode.window.createWebviewPanel(
        'viewPersonalizedQuestions',
        'View Quiz Questions',
        vscode.ViewColumn.One,
        { enableScripts: true }
    );

    const data = {
        webviewStyleTag: `<style>${webviewStyles}</style>`,
        totalQuestions: reorderedQuestions.length,
        summaryTable: buildSummaryTable(),
        questionsTable: questionsTable,
        originalData: JSON.stringify(reorderedQuestions),
        questionLabels: JSON.stringify(questionLabels)

    };
    panel.webview.html = Util.renderMustache('quizQuestions.mustache.html', data);
    // Handle messages from the Webview
    panel.webview.onDidReceiveMessage(async (message) => {
        if (message.type === 'saveChanges') {
            reorderedQuestions[message.index].highlightedCode = message.updatedCode;
            reorderedQuestions[message.index].text = message.updatedQuestion;
            logToFile('Re-assigning personalizedQuestonsData with reordered questions from saveChanges');
            state.personalizedQuestionsData = reorderedQuestions;
            await Util.saveDataToFile('gvQLC.quizQuestions.json', state.personalizedQuestionsData);
            vscode.window.showInformationMessage('Changes saved successfully!');
        }

        if (message.type === 'toggleExclude') {
            reorderedQuestions[message.index].excludeFromQuiz = message.excludeStatus;
            logToFile('Re-assigning personalizedQuestonsData with reordered questions from toggleExclude');
            state.personalizedQuestionsData = reorderedQuestions;
            await Util.saveDataToFile('gvQLC.quizQuestions.json', state.personalizedQuestionsData);
            const countFor = questionCounts();
            await panel.webview.postMessage({
                type: 'updateQuestionCounts',
                index: message.index,
                excluded: reorderedQuestions[message.index].excludeFromQuiz,
                summary: allStudents.map(countFor),
                colors: reorderedQuestions.map(question => countFor(studentNameFor(question)).color),
            });
        }

        if (message.type === 'editQuestion') {
            vscode.window.showErrorMessage("Prepare openQuestionPanel and uncomment line below", message, { modal: true }, "OK");
            // openEditQuestionPanel(message.index);
        }

        if (message.type === 'refreshView') {
            state.personalizedQuestionsData = [];
            state.commentsData = [];
            state.questionsData = [];
            state.dataLoaded = false;
            panel.dispose();
            vscode.commands.executeCommand('gvqlc.viewQuizQuestions');
        }

        if (message.type === 'showInformationMessage') {
            vscode.window.showInformationMessage(message.message);
        }

        if (message.type === 'showErrorMessage') {
            vscode.window.showErrorMessage(message.message);
        }
    });
});
