/************************************************************************************
 * 
 * questionViewHelpers.ts
 * 
 * Helpers for testing the quiz question view
 * 
 * (C) 2025 Zachary Kurmas
 * *********************************************************************************/


import { InputBox, VSBrowser, WebView, Workbench } from 'vscode-extension-tester';
import { By, until, WebElement, Key } from 'selenium-webdriver';
import { openWorkspace } from './systemHelpers';
import { expect } from 'chai';


export async function setUpQuizQuestionWebView(folder: string, expectedQuestionTotal: string): Promise<{
    view: WebView;
    summaryContainer: WebElement;
}> {
    const driver = VSBrowser.instance.driver;
    await openWorkspace(folder);

    // Run the command
    await (new Workbench()).executeCommand('gvQLC: View Quiz Questions');

    const tab = await driver.wait(until.elementLocated(By.css('[aria-label="View Quiz Questions"]')), 15_000);
    await driver.wait(until.elementIsVisible(tab), 5_000);

    // Switch to the frame containing the new view
    const view = new WebView();
    await view.switchToFrame(15_000);

    // Check the title and number of questions.
    const element = await driver.wait(until.elementLocated(By.css('h1')), 10_000);
    expect(await element.getText()).has.string('All Quiz Questions');
    const element2 = await view.findWebElement(By.css('.total-count'));
    expect(await element2.getText()).to.have.string(`Total Questions: ${expectedQuestionTotal}`);

    const summaryContainer = await view.findWebElement(By.css('#summaryTableContainer'));

    return { view, summaryContainer };
}

type QuestionData = {
    rowIndex: number,
    rowLabel: string,
    color: string,
    file: string,
    code: string,
    question: string
};

export async function switchTheme(view: WebView, name: string) {
    const driver = VSBrowser.instance.driver;
    await driver.switchTo().defaultContent();
    // Open Preferences: Color Theme (Ctrl+K Ctrl+T).
    const modifier = process.platform === 'darwin' ? Key.COMMAND : Key.CONTROL;
    await driver.actions().keyDown(modifier).sendKeys('k', 't').keyUp(modifier).perform();
    const picker = await InputBox.create();
    await picker.setText(name);
    await picker.confirm();
    await view.switchToFrame();
    await driver.wait(() => driver.executeScript<boolean>(
        'return document.body.dataset.vscodeThemeName === arguments[0]', name
    ), 5_000, `Waiting for theme ${name}`);
}

// Resolve theme expressions in the webview rather than expecting one theme's RGB values.
export async function verifyThemeBackground(element: WebElement, color: string) {
    const colors = await VSBrowser.instance.driver.executeScript<string[]>(`
        const probe = document.createElement('span');
        probe.style.backgroundColor = arguments[1];
        document.body.appendChild(probe);
        const colors = [getComputedStyle(arguments[0]).backgroundColor,
                        getComputedStyle(probe).backgroundColor];
        probe.remove();
        return colors;
    `, element, color);
    expect(colors[0]).to.equal(colors[1]);
}

export async function verifyQuestionDisplayed(view: WebView, questionData: QuestionData) {
    const row = await view.findWebElement(By.css(`#row-${questionData.rowIndex}`));
    const cells = await row.findElements(By.css('td'));
    expect(await row.isDisplayed()).to.be.true;

    expect(await cells[0].getText()).to.equal(questionData.rowLabel);
    await verifyThemeBackground(cells[0], questionData.color);

    expect(await cells[1].getText()).to.equal(questionData.file);

    const codeArea = await cells[2].findElement(By.css('textarea'));
    const actualText = await codeArea.getText();
    if (actualText !== questionData.code) {
        console.log("Expected");
        console.log(questionData.code);
        console.log("Actual");
        console.log(await codeArea.getText());
    }
    expect(actualText).to.equal(questionData.code);

    const questionArea = await cells[3].findElement(By.css('textArea'));
    expect(await questionArea.getText()).to.equal(questionData.question);
}

type SummaryData = {
    name: string,
    questionCount: number,
    hasQuestions: boolean,
    color: string,
};

export async function verifySummaryDisplayed(container: WebElement, summaryData: SummaryData) {
    const row = await container.findElement(By.xpath(`.//tr[td[1][contains(normalize-space(.), "${summaryData.name}")]]`));
    await verifyThemeBackground(row, summaryData.color);

    const cells = await row.findElements(By.css('td'));
    expect(await cells[1].getText()).to.equal(summaryData.questionCount.toString());
    const expected = summaryData.hasQuestions ? '✓' : '✗';
    expect(await cells[2].getText()).to.equal(expected);
}

export async function verifyVisibility(view: WebView, expectedVisibility: Record<string, boolean>) {
    const tbody = await view.findWebElement(By.css('#questionsTableBody'));
    const rows = await tbody.findElements(By.css('tr'));
    for (const row of rows) {
        const label = await row.getAttribute('data-label');
        if (label === null) {
            throw new Error('Question row is missing its data-label attribute');
        }
        expect(await row.isDisplayed(), `Visibility of ${label} should be ${expectedVisibility[label]}`).to.equal(expectedVisibility[label]);
    }
}

export async function searchFor(term: string | null = null) {
    const searchBox = await VSBrowser.instance.driver.findElement(By.id("searchInput"));
    await searchBox.clear();
    if (term !== null) {
        await searchBox.sendKeys(term);
    }
    await searchBox.sendKeys(Key.RETURN);
}
