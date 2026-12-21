/************************************************************************************
 *
 * systemHelpers.ts
 *
 * Helpers for system tests
 *
 * (C) 2025 Zachary Kurmas
 * *********************************************************************************/

import {
  Workbench,
  Notification,
  NotificationType,
  WebDriver,
  VSBrowser,
  TextEditor,
} from "vscode-extension-tester";
import { By, until, error } from "selenium-webdriver";
import { expect } from "chai";
import * as path from "path";
import * as fs from "fs-extra";

async function openWorkspaceFromPath(folder: string) {
  const driver = VSBrowser.instance.driver;
  let basename = path.basename(folder);

  await VSBrowser.instance.openResources(folder, async () => {
    const selector = By.css(`[aria-label="Explorer Section: ${basename}"]`);
    const element = await driver.wait(until.elementLocated(selector), 10_000);
    await driver.wait(until.elementIsVisible(element), 5_000);
  });

  await new Workbench().wait();
}

export function fixturePath(fixtureName: string) {
  const answer = path.resolve(
    path.join(process.cwd(), "test-fixtures", fixtureName)
  );
  const msg = `Fixture path ${answer} should exist but does not.`;
  expect(fs.existsSync(answer), msg).to.be.true;
  return answer;
}

export async function openWorkspace(folder: string) {
  return await openWorkspaceFromPath(fixturePath(folder));
}

export async function makeTempCopy(folder: string) {
  const sourceDir = fixturePath(folder);
  const tempWorkspaceDir = await fs.mkdtemp(
    path.resolve(path.join(process.cwd(), "test-fixtures-tmp", folder + "-"))
  );

  console.log(`copying ${sourceDir} to ${tempWorkspaceDir}`);
  await fs.copy(sourceDir, tempWorkspaceDir);

  const msg = `Temp fixture path ${tempWorkspaceDir} should exist but does not.`;
  expect(fs.existsSync(tempWorkspaceDir), msg).to.be.true;
  return tempWorkspaceDir;
}

export async function openTempWorkspace(folder: string) {
  const tempWorkspaceDir = await makeTempCopy(folder);
  await openWorkspaceFromPath(tempWorkspaceDir);
  return tempWorkspaceDir;
}

export async function waitForNotification(
  type: NotificationType,
  matcher: (str: string) => boolean,
  timeout = 4000
): Promise<string> {
  let numNotifications = 0;
  let messages: string[] = [];
  let matchedMessage: string | undefined;
  const center = await new Workbench().openNotificationsCenter();

  try {
    await VSBrowser.instance.driver.wait(async () => {
      numNotifications = 0;
      messages = [];
      try {
        const notifications = await center.getNotifications(type);
        if (notifications.length === 0) {
          return false;
        }
        for (const n of notifications) {
          const message = await n.getMessage();
          if (matcher(message)) {
            matchedMessage = message;
            return true;
          } else {
            messages.push(message);
          }
          ++numNotifications;
        }
        return false;
      } catch (innerErr) {
        if (innerErr instanceof error.StaleElementReferenceError) {
          console.warn(
            "Stale element while reading message, retrying...",
            innerErr.message
          );
          return false;
        } else {
          throw innerErr;
        }
      }
    }, timeout);
  } catch (err) {
    if (err instanceof error.TimeoutError) {
      console.log("Giving up waiting for notification");
      await logAllNotifications();
      console.log("-----");

      //  I don't rememer why I thought we needed this.
      // if (notifications.length > 0) { await center.clearAllNotifications(); }

      if (numNotifications === 0) {
        expect.fail("No notifications appeared.");
      } else {
        expect.fail(
          `None of these notifications matched the target: ${messages
            .map((msg) => `"${msg}"`)
            .join(", ")}`
        );
      }
    } else {
      // re-throwing error.
      throw err;
    }
  }
  return matchedMessage!;
}

// Use when debugging why the target string doesn't match
// any of the notifications
export function makeVerboseEqualityMatcher(target: string) {
  return (message: string) => {
    console.log(`Comparing =>${message}<= and =>${target}<=`);
    const answer = message === target;
    console.log("Result: ", answer);
    return answer;
  };
}

export async function logAllNotifications(label?: string) {
  const center = await new Workbench().openNotificationsCenter();
  const allTypes = [
    NotificationType.Error,
    NotificationType.Warning,
    NotificationType.Info,
  ];
  for (const notificationType of allTypes) {
    let messages: string[] = [];
    let notifications = [];
    while (true) {
      try {
        notifications = await center.getNotifications(notificationType);
        break;
      } catch (innerErr) {
        if (innerErr instanceof error.StaleElementReferenceError) {
          console.log("!!! Stale error getting notifications: ", innerErr.message);
          continue;
        } else {
          throw innerErr;
        }
      }
    }

    for (const n of notifications) {
      try {
        messages.push(await n.getMessage());
      } catch (e) {
        messages.push(`Error: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (label) {
      console.log(label);
    }
    console.log(notificationType);
    console.log(messages);
  }
}

export async function assertNumNotifications(expectedNum: number) {
  const center = await new Workbench().openNotificationsCenter();
  const allTypes = [
    NotificationType.Error,
    NotificationType.Warning,
    NotificationType.Info,
  ];
  let observedNotificationTotal = 0;
  for (const notificationType of allTypes) {
    const notifications = await center.getNotifications(notificationType);
    observedNotificationTotal += notifications.length;
  }
  if (observedNotificationTotal !== expectedNum) {
    console.log(
      `logging all notifications because ${observedNotificationTotal} !== ${expectedNum}`
    );
    await logAllNotifications();
  }
  expect(observedNotificationTotal).to.equal(expectedNum);
}

export async function dismissAllNotifications() {
  const center = await new Workbench().openNotificationsCenter();
  await center.clearAllNotifications(); // clears everything
  await center.close();
}

export async function openFile(filePath: string) {
  const timeoutMs = 10000;
  const quickOpen = await new Workbench().openCommandPrompt();
  await quickOpen.setText(filePath);

  const driver = VSBrowser.instance.driver;
  await driver.wait(async () => {
    try {
      const [first] = await quickOpen.getQuickPicks();
      return first && (await first.getLabel()) === path.basename(filePath);
    } catch (err) {
      if (err instanceof error.StaleElementReferenceError) return false;
      throw err;
    }
  }, timeoutMs, `Waiting for Quick Open to find ${filePath}`, 50);
  await quickOpen.confirm();

  await driver.wait(async () => {
    try {
      const active = new TextEditor();
      return (await active.getFileUri())?.endsWith(`/${filePath}`);
    } catch (err) {
      if (err instanceof error.NoSuchElementError ||
          err instanceof error.StaleElementReferenceError) return false;
      throw err;
    }
  }, timeoutMs, `Waiting for ${filePath} to open in the editor`, 50);
  const editor = new TextEditor();
  await editor.setCursor(1, 1);
  return editor;
}

export async function actAndAwaitUpdate(
  path: string,
  action: () => Promise<void>,
  timeout = 15000
) {
  const originalParsedInput = JSON.parse(fs.readFileSync(path, "utf-8"));
  if (
    !("data" in originalParsedInput) ||
    !("uniqID" in originalParsedInput) ||
    !("timestamp" in originalParsedInput)
  ) {
    console.log(
      "Object in ",
      originalParsedInput,
      "does not have the expected structure."
    );
    console.log(fs.readFileSync(path, "utf-8"));
  }
  expect(originalParsedInput).to.have.property("data");
  expect(originalParsedInput).to.have.property("uniqID");
  expect(originalParsedInput).to.have.property("timestamp");

  await action();

  const updated = await VSBrowser.instance.driver.wait(async () => {
    try {
      const current = await fs.readJson(path);
      return current.uniqID !== originalParsedInput.uniqID && current;
    } catch (err) {
      // A read can catch the file partway through a write.
      if (err instanceof SyntaxError) return false;
      throw err;
    }
  }, timeout, `Waiting for a new uniqID in ${path}`, 50);
  return updated.data;
}
