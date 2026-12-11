import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it } from 'vitest';
import { ShortcutsModal } from '../../src/components/workspace/ShortcutsModal';
import {
  DESKTOP_INSTALL_LINES,
  LOCAL_DATA_NOTE,
  WELCOME_DISMISSED_KEY,
  WELCOME_PRIVACY,
  WELCOME_TIPS,
  WELCOME_TITLE,
  WelcomeBanner,
  dismissWelcome,
  installHelpAfterPress,
  isWelcomeDismissed,
  readWelcomeDismissed,
  welcomeBelongsOnHome,
  welcomeDismissedInSession,
} from '../../src/components/workspace/WelcomeBanner';
import { deleteWorkspaceMeta, getWorkspaceMeta, setWorkspaceMeta } from '../../src/lib/idb';

beforeEach(async () => {
  await deleteWorkspaceMeta(WELCOME_DISMISSED_KEY);
  await readWelcomeDismissed();
});

function markup(onOpenBackup?: () => void) {
  return renderToStaticMarkup(createElement(WelcomeBanner, { onOpenBackup }));
}

it('renders the Chinese welcome card, privacy note, and address-bar install tip', () => {
  const html = markup();
  expect(html).toContain(WELCOME_TITLE);
  expect(html).toContain(WELCOME_PRIVACY);
  expect(html).toContain('data-canvas-overlay');
  expect(html).toContain('开始使用');
  expect(html).toContain('安装为桌面应用');
  expect(html).not.toContain('备份 / 导入');
  expect(html).not.toContain('localStorage');
  for (const tip of WELCOME_TIPS) {
    expect(html).toContain(tip.action);
    expect(html).toContain(tip.detail);
  }
  for (const line of DESKTOP_INSTALL_LINES) expect(html).toContain(line);
  expect(html).toContain('hidden=""');
});

it('offers backup import only when a handler is provided', () => {
  expect(markup(() => undefined)).toContain('备份 / 导入');
});

it('belongs on an empty home board and toggles the manual install tip', () => {
  expect(welcomeBelongsOnHome('home', 0)).toBe(true);
  expect(welcomeBelongsOnHome('home', 1)).toBe(false);
  expect(welcomeBelongsOnHome('board-1', 0)).toBe(false);
  expect(installHelpAfterPress(false, false)).toBe(true);
  expect(installHelpAfterPress(false, true)).toBe(false);
  expect(installHelpAfterPress(true, true)).toBe(false);
  expect(isWelcomeDismissed(true)).toBe(true);
  expect(isWelcomeDismissed(false)).toBe(false);
  expect(isWelcomeDismissed(undefined)).toBe(false);
  expect(isWelcomeDismissed('true')).toBe(false);
});

it('persists welcome dismissal through IndexedDB workspace meta', async () => {
  expect(WELCOME_DISMISSED_KEY).toBe('welcomeDismissed');
  expect(await getWorkspaceMeta<boolean>(WELCOME_DISMISSED_KEY)).toBeUndefined();
  expect(await readWelcomeDismissed()).toBe(false);
  expect(welcomeDismissedInSession()).toBe(false);

  await dismissWelcome();
  expect(await getWorkspaceMeta<boolean>(WELCOME_DISMISSED_KEY)).toBe(true);
  expect(await readWelcomeDismissed()).toBe(true);
  expect(welcomeDismissedInSession()).toBe(true);
  expect(markup()).toBe('');

  await setWorkspaceMeta(WELCOME_DISMISSED_KEY, false);
  expect(await readWelcomeDismissed()).toBe(false);
  expect(markup()).toContain(WELCOME_TITLE);
});

it('explains desktop install and local backup inside the shortcuts help', () => {
  const html = renderToStaticMarkup(createElement(ShortcutsModal, { onClose: () => undefined }));
  expect(html).toContain('安装到桌面与本地数据说明');
  expect(html).toContain('快捷键');
  for (const line of DESKTOP_INSTALL_LINES) expect(html).toContain(line);
  expect(html).toContain(LOCAL_DATA_NOTE);
  expect(html).not.toContain('localStorage');
});
