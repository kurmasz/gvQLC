/************************************************************************************
 * 
 * viewQuizQuestions.test.ts
 * 
 * Test the viewQuizQuestions command.
 * 
 * IMPORTANT: Remember: VSCode and the extension are _not_ re-set between tests.
 * these tests must run in order.
 * 
 * (C) 2025 Zachary Kurmas
 * *********************************************************************************/

import { WebView, VSBrowser, NotificationType, Workbench } from 'vscode-extension-tester';
import { By, WebElement } from 'selenium-webdriver';
import { logAllNotifications, openWorkspace, waitForNotification } from '../helpers/systemHelpers';
import {
    setUpQuizQuestionWebView, switchTheme, verifyQuestionDisplayed, verifySummaryDisplayed, verifyThemeBackground
} from '../helpers/questionViewHelpers';
import {ViewColors} from '../../src/sharedConstants';


import { expect } from 'chai';

describe('viewQuizQuestions', function () {
    let view: WebView;
    let summaryContainer: WebElement;

    this.timeout(150_000);

    after(async function() {
        await VSBrowser.instance.driver.switchTo().defaultContent();
    });

    /////////////////////////
    //
    // Folder with no data
    //
    /////////////////////////
    it('notifies when a folder has no gvQLC data', async () => {
        await openWorkspace( 'cis371_server_empty');
        await (new Workbench()).executeCommand('gvQLC: View Quiz Questions');

        await waitForNotification(NotificationType.Info, (message) => message === 'No personalized questions added yet!');
    });

    /////////////////////////
    //
    // Folder with data
    //
    ///////////////////////// 
    it('opens the folder, runs the command and shows the title and total questions', async () => {      
        ({view, summaryContainer} = await setUpQuizQuestionWebView('cis371_server', '14'));
    });

    it('uses theme tokens and follows live theme updates without rebuilding the view', async () => {
        const result = await VSBrowser.instance.driver.executeScript<string | null>(`
            const body = document.body;
            const originalStyle = body.getAttribute('style');
            const check = (selector, property, token) => {
                const probe = document.createElement('span');
                probe.style[property] = 'var(' + token + ')';
                body.appendChild(probe);
                const actual = getComputedStyle(document.querySelector(selector))[property];
                const expected = getComputedStyle(probe)[property];
                probe.remove();
                if (actual !== expected) throw new Error(selector + ': ' + actual + ' !== ' + expected);
            };
            try {
                check('body', 'backgroundColor', '--vscode-editor-background');
                check('body', 'color', '--vscode-editor-foreground');
                check('.code-area', 'color', '--vscode-editor-foreground');
                check('.question-area', 'backgroundColor', '--vscode-input-background');
                check('#searchInput', 'color', '--vscode-input-foreground');
                check('#refreshBtn', 'backgroundColor', '--vscode-button-background');
                check('#toggleSummaryBtn', 'backgroundColor', '--vscode-button-secondaryBackground');
                check('#rowsPerPage', 'backgroundColor', '--vscode-dropdown-background');
                check('input[type="checkbox"]', 'backgroundColor', '--vscode-checkbox-background');
                // VS Code changes CSS variables when switching themes. Exercise the same live path.
                for (const color of ['rgb(240, 240, 240)', 'rgb(30, 30, 30)', 'rgb(0, 0, 0)']) {
                    body.style.setProperty('--vscode-editor-background', color);
                    body.style.setProperty('--vscode-button-background', color);
                    check('body', 'backgroundColor', '--vscode-editor-background');
                    check('.code-area', 'backgroundColor', '--vscode-editor-background');
                    check('#refreshBtn', 'backgroundColor', '--vscode-button-background');
                    check('.page-btn.active', 'backgroundColor', '--vscode-button-background');
                }
                return null;
            } catch (error) {
                return String(error);
            } finally {
                if (originalStyle === null) body.removeAttribute('style');
                else body.setAttribute('style', originalStyle);
            }
        `);
        expect(result).to.equal(null);
    });

    it('updates the open quiz view when switching built-in color themes', async () => {
        const themes = [
            'Light Modern', 'Abyss', 'Solarized Light', 'Monokai', 'Light High Contrast',
            'Dark High Contrast', 'Quiet Light', 'Red', 'Solarized Dark', 'Dark Modern'
        ];
        // Keep the original elements so a webview reload fails the test.
        const body = await view.findWebElement(By.css('body'));
        const original = await body.getAttribute('data-vscode-theme-name');
        if (!original) throw new Error('Missing VS Code theme name');
        const code = await view.findWebElement(By.css('.code-area'));
        const button = await view.findWebElement(By.id('refreshBtn'));
        const highlight = await view.findWebElement(By.css('#row-0 td'));

        try {
            for (const name of themes) {
                if (name === original) continue;
                const before = await body.getCssValue('background-color');
                await switchTheme(view, name);
                expect(await body.getCssValue('background-color'), name).to.not.equal(before);
                await verifyThemeBackground(body, 'var(--vscode-editor-background)');
                await verifyThemeBackground(code, 'var(--vscode-editor-background)');
                await verifyThemeBackground(button, 'var(--vscode-button-background)');
                await verifyThemeBackground(highlight, ViewColors.GREEN);
            }
        } finally {
            await switchTheme(view, original);
        }
    });

    it('displays the first queston', async () => {
        const expected = `                while line := file.readline():
                    socket.send_text_line(line)`;

        await verifyQuestionDisplayed(view, {
            rowIndex: 0,
            rowLabel: '1a',
            color: ViewColors.GREEN,
            file: 'antonio/my_http_server.py',
            code: expected,
            question: "Explain the difference between `=` and `:=`",
        });
    });

    it('displays the third queston', async () => {
        await verifyQuestionDisplayed(view, {
            rowIndex: 2,
            rowLabel: '2a',
            color: ViewColors.GREEN,
            file: 'awesome/my_http_server.py',
            code: "        list_directory += f'<li><a href=\"{file}\">{file}</a></li>'",
            question: "Why is `file` listed twice?",
        });
    });

    it('displays the fourth queston', async () => {
        await verifyQuestionDisplayed(view, {
            rowIndex: 3,
            rowLabel: '2b',
            color: ViewColors.GREEN,
            file: 'awesome/my_http_server.py',
            code: "        server_socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)",
            question: "What is `SO_REUSEADDR`?",
        });
    });

    it('displays the eigth question', async () => {
        const expected = `        socket.send_text_line("HTTP/1.0 404 NOT FOUND")
        socket.send_text_line("Content-Type: text/html")
        socket.send_text_line(f"Content-Length: {len(message) + 2}") # +2 for CR/LF
        socket.send_text_line(f"Connection: close")
        socket.send_text_line("")
        socket.send_text_line(message)`;

        await verifyQuestionDisplayed(view, {
            rowIndex: 7,
            rowLabel: '5a',
            color: ViewColors.YELLOW,
            file: 'george/my_http_server.py',
            code: expected,
            question: "What is the +2 for?",
        });
    });

    it('displays a blue question', async () => {
        const expected = `        server_socket.bind((HOST, port))
        server_socket.listen()`;

        await verifyQuestionDisplayed(view, {
            rowIndex: 10,
            rowLabel: '6c',
            color: ViewColors.BLUE,
            file: 'jim/my_http_server.py',
            code: expected,
            question: "What is the difference between `bind` and `listen`?",
        });
    });

    it('displays the last question', async () => {
        await verifyQuestionDisplayed(view, {
            rowIndex: 13,
            rowLabel: '8b',
            color: ViewColors.GREEN,
            file: 'uncle_bob/my_http_server.py',
            code: " if os.path.isdir(path) or os.path.isdir(f'{path}/') or path[-1] == '/':",
            question: "What is the significance of `path[-1] == '/'? What exactly is being checked, and what does that mean at a high level? ",
        });
    });

    /////////////////////////
    //
    // Student Summary
    //
    /////////////////////////
    it('does not initially display the summary', async () => {
        const container = await view.findWebElement(By.css('#summaryTableContainer'));
        expect(await container.isDisplayed()).to.be.false;
    });

    it('displays the sudent summary when "Toggle Student Summary" clicked.', async () => {
        const button = await view.findWebElement(By.id('toggleSummaryBtn'));
        expect(await button.isDisplayed()).to.be.true;
        await button.click();

       // summaryContainer = await view.findWebElement(By.css('#summaryTableContainer'));
        expect(await summaryContainer.isDisplayed()).to.be.true;

        const header = await summaryContainer.findElement(By.css('h2'));
        expect(await header.getText()).to.equal('Student Question Summary');
    });

    it('displays all students in alphabetical order', async () => {
        const nameCells = await summaryContainer.findElements(By.css('tbody tr td:first-child'));
        const names = await Promise.all(nameCells.map(cell => cell.getText()));
        expect(names).to.deep.equal([
            'antonio', 'awesome', 'caleb2', 'cooper', 'george', 'jim', 'larry',
            'neptune_man', 'sam', 'taylor', 'team_1', 'team_name', 'uncle_bob'
        ]);
    });

    it('generates a correct summary for first student', async () => {
        await verifySummaryDisplayed(summaryContainer, {
            name: 'antonio',
            questionCount: 2,
            color: ViewColors.GREEN,
            hasQuestions: true
        });
    });

    it('generates a correct summary for awesome', async () => {
        await verifySummaryDisplayed(summaryContainer, {
            name: 'awesome',
            questionCount: 2,
            color: ViewColors.GREEN,
            hasQuestions: true
        });
    });

    it('generates a correct summary for caleb', async () => {
        await verifySummaryDisplayed(summaryContainer, {
            name: 'caleb',
            questionCount: 1,
            color: ViewColors.YELLOW,
            hasQuestions: true
        });
    });

    it('generates a correct summary for larry', async () => {
        await verifySummaryDisplayed(summaryContainer, {
            name: 'larry',
            questionCount: 0,
            color: ViewColors.RED,
            hasQuestions: false
        });
    });

    it('generates a correct summary for george', async () => {
        await verifySummaryDisplayed(summaryContainer, {
            name: 'george',
            questionCount: 1,
            color: ViewColors.YELLOW,
            hasQuestions: true
        });
    });

    it('generates a correct summary for last student', async () => {
        await verifySummaryDisplayed(summaryContainer, {
            name: 'uncle_bob',
            questionCount: 2,
            color: ViewColors.GREEN,
            hasQuestions: true
        });
    });

    it('hides the summary when toggled', async () => {
        const button = await view.findWebElement(By.id('toggleSummaryBtn'));
        expect(await button.isDisplayed()).to.be.true;
        await button.click();

        const container = await view.findWebElement(By.css('#summaryTableContainer'));
        expect(await container.isDisplayed()).to.be.false;
    });
});
