// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { APP_START_SCRIPT, markAppStarted } from './app-start.ts';

const SUPPORTED = 'govuk-frontend-supported';
const supported = () => document.body.classList.contains(SUPPORTED);
const listeners: [string, EventListenerOrEventListenerObject, boolean][] = [];

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom has no noModule, which the script checks for to know the browser can run the app.
  if (!('noModule' in HTMLScriptElement.prototype)) {
    Object.defineProperty(HTMLScriptElement.prototype, 'noModule', {
      configurable: true,
      value: false,
    });
  }
  // Each test runs the script afresh, so keep its listeners to take them off again afterwards.
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
    listeners.push([type, listener, options === true]);
    add(type, listener, options);
  });
  new Function(APP_START_SCRIPT)();
});

afterEach(() => {
  for (const [type, listener, capture] of listeners.splice(0)) {
    window.removeEventListener(type, listener, capture);
  }
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.className = '';
  document.body.replaceChildren();
  delete (window as Window & { fphdAppStarted?: boolean }).fphdAppStarted;
});

function failToLoad(tagName: 'script' | 'img') {
  const element = document.createElement(tagName);
  document.body.append(element);
  element.dispatchEvent(new Event('error'));
}

it('marks the page as able to run the app before it starts', () => {
  expect(supported()).toBe(true);
});

it('falls back to the page without JavaScript when a script fails to load', () => {
  failToLoad('script');

  expect(supported()).toBe(false);
});

it('falls back when a module preload fails', () => {
  const link = document.createElement('link');
  link.rel = 'modulepreload';
  document.body.append(link);
  link.dispatchEvent(new Event('error'));

  expect(supported()).toBe(false);
});

it('falls back when the app throws before it starts', () => {
  window.dispatchEvent(new ErrorEvent('error', { message: 'Unexpected token' }));

  expect(supported()).toBe(false);
});

it('falls back when the dynamic import of the app is rejected', () => {
  window.dispatchEvent(new Event('unhandledrejection'));

  expect(supported()).toBe(false);
});

it('waits for a slow app however long it takes after the page has loaded', () => {
  window.dispatchEvent(new Event('load'));
  vi.advanceTimersByTime(60_000);

  expect(supported()).toBe(true);
});

it('keeps the class when an image fails to load', () => {
  failToLoad('img');

  expect(supported()).toBe(true);
});

it('keeps the class once the app has started', () => {
  markAppStarted();
  failToLoad('script');
  window.dispatchEvent(new ErrorEvent('error', { message: 'Unexpected token' }));
  window.dispatchEvent(new Event('unhandledrejection'));

  expect(supported()).toBe(true);
});

it('puts the class back when the app starts after an error it recovered from', () => {
  window.dispatchEvent(new ErrorEvent('error', { message: 'Unexpected token' }));
  expect(supported()).toBe(false);

  markAppStarted();

  expect(supported()).toBe(true);
});
