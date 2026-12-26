import { describe, expect, it } from 'vitest';
import { appName, findElement, findNamed, findWindow, subject, whereabouts } from './find.js';
import type { Element, OpenWindow } from './port.js';
import { consequenceOf, consequenceOfKeys } from './risk.js';

let next = 0;
const thing = (role: string, name: string, over: Partial<Element> = {}): Element => ({
  id: ++next, role, name, value: '', enabled: true, focused: false, selected: false, password: false,
  inPage: false, pressable: role !== 'text', x: 0, y: 0, width: 10, height: 10, ...over,
});
const win = (app: string, title: string, id = ++next): OpenWindow => ({
  id, app, title, pid: 1, x: 0, y: 0, width: 900, height: 600, state: 'restored', monitor: 1, responding: true,
});

describe('finding what was meant', () => {
  const page = [thing('text', 'Save your work'), thing('button', 'Save'), thing('button', 'Save as...'), thing('link', 'Download'), thing('edit', 'Search')];

  it.each([
    ['the Save button', 'Save'], ['save', 'Save'], ['Save as', 'Save as...'], ['download button', 'Download'], ['the search box', 'Search'],
  ])('%s', (asked, name) => expect(findElement(page, asked).best?.name).toBe(name));

  it('does not choose between two that fit equally well', () => {
    const found = findElement([thing('button', 'Delete', { y: 10 }), thing('button', 'Delete', { y: 90 })], 'delete button');
    expect(found.best).toBeNull();
    expect(found.among).toHaveLength(2);
  });

  it('finds nothing rather than something near', () => {
    expect(findElement(page, 'the print button').among).toEqual([]);
    expect(findElement([thing('button', 'Save', { enabled: false })], 'save').among).toEqual([]);
  });

  it('reads through a shortcut and an underlined letter', () => {
    expect(findElement([thing('menu item', '&Paste (Ctrl+V)')], 'paste').best).not.toBeNull();
  });

  it('knows applications by the names people use', () => {
    const open = [win('chrome.exe', 'YouTube - Google Chrome'), win('notepad.exe', 'list.txt - Notepad'), win('chrome.exe', 'Inbox - Gmail - Google Chrome')];
    expect(findWindow(open, 'Chrome').best?.title).toContain('YouTube');
    expect(findWindow(open, 'gmail').best?.title).toContain('Inbox');
    expect(findWindow(open, 'Photoshop').best).toBeNull();
    expect(appName(win('applicationframehost.exe', 'Weather - Settings'))).toBe('Settings');
    expect(subject(open[0] as OpenWindow)).toBe('YouTube');
    expect(subject(open[2] as OpenWindow)).toBe('Inbox - Gmail');
  });

  it('prefers the plainest name in the Start menu', () => {
    const menu = [{ name: 'Word' }, { name: 'Word Mobile Help' }, { name: 'WordPad' }];
    expect(findNamed(menu, 'word').best?.name).toBe('Word');
    expect(findNamed(menu, 'my iron man project').best).toBeNull();
  });

  it('points the way a person would', () => {
    const window = { x: 100, y: 100, width: 900, height: 600 };
    expect(whereabouts({ x: 950, y: 110, width: 20, height: 20 }, window)).toBe('at the top right');
    expect(whereabouts({ x: 540, y: 390, width: 20, height: 20 }, window)).toBe('in the middle');
  });
});

describe('what must be asked about first', () => {
  it.each([
    ['Send', 'sends'], ['Reply all', 'sends'], ['Post', 'sends'], ['Delete', 'deletes'], ['Move to Recycle Bin and delete', 'deletes'],
    ["Don't Save", 'deletes'], ['Buy now', 'buys'], ['Place your order', 'buys'], ['Install', 'installs'], ['Turn off firewall', 'changes security'],
    ['Accept all', 'agrees'],
  ] as const)('%s %s', (name, what) => expect(consequenceOf(name)).toBe(what));

  it.each(['Save', 'Cancel', 'Back', 'File', 'Search', 'Bold', 'New tab', 'Play', 'Download'])('%s does not', (name) =>
    expect(consequenceOf(name)).toBeNull());

  it('reads the question a plain yes is answering', () => {
    expect(consequenceOf('Yes', 'Are you sure you want to permanently delete this file?')).toBe('deletes');
    expect(consequenceOf('OK', 'Your settings were saved.')).toBeNull();
  });

  it('knows Enter sends in a chat and starts a line in a document', () => {
    expect(consequenceOfKeys('enter', { app: 'discord.exe', title: '#general' })).toBe('sends');
    expect(consequenceOfKeys('ctrl+enter', { app: 'chrome.exe', title: 'Compose - Gmail' })).toBe('sends');
    expect(consequenceOfKeys('enter', { app: 'notepad.exe', title: 'list' })).toBeNull();
    expect(consequenceOfKeys('enter', { app: 'chrome.exe', title: 'Shop', focused: { name: 'Card number', inPage: true } })).toBe('sends');
    expect(consequenceOfKeys('enter', { app: 'chrome.exe', title: 'Shop', focused: { name: 'Search products', inPage: true } })).toBeNull();
    expect(consequenceOfKeys('shift+delete', { app: 'explorer.exe', title: 'Documents' })).toBe('deletes');
    expect(consequenceOfKeys('ctrl+s', { app: 'chrome.exe', title: 'Gmail' })).toBeNull();
  });
});
