// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';

import { UntilHydrated } from './until-hydrated.tsx';

function Form() {
  return (
    <form>
      <input name="q" />
      <UntilHydrated>
        <button type="submit">Apply filters</button>
      </UntilHydrated>
    </form>
  );
}

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

it('puts its content in the server markup', () => {
  const html = renderToString(<Form />);

  expect(html).toContain('<div class="fphd-until-hydrated"><button type="submit">Apply filters');
});

it('removes its content once the page has hydrated, without a hydration error', async () => {
  const container = document.createElement('div');
  container.innerHTML = renderToString(<Form />);
  document.body.append(container);
  const onRecoverableError = vi.fn();

  await act(async () => {
    hydrateRoot(container, <Form />, { onRecoverableError });
  });

  expect(container.querySelector('button')).toBeNull();
  expect(container.querySelector('input')).not.toBeNull();
  expect(onRecoverableError).not.toHaveBeenCalled();
});

it('never renders its content when it first mounts after hydration', () => {
  const rendered = vi.fn();
  function Probe() {
    rendered();
    return null;
  }

  const { container } = render(
    <UntilHydrated>
      <Probe />
    </UntilHydrated>,
  );

  expect(container.querySelector('.fphd-until-hydrated')).toBeNull();
  expect(rendered).not.toHaveBeenCalled();
});
