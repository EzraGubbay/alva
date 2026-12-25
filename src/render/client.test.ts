import { describe, expect, it } from 'vitest';
import { createRenderer, type RenderPort, type RenderResult } from './client';
import type { Rendered } from './document';

const rendered = (html: string): Rendered => ({ frontMatter: null, html, hasMath: false, hasMermaid: false });

function fakePort() {
  const posted: { id: number; md: string }[] = [];
  let deliver: (msg: RenderResult) => void = () => {};
  let created = 0;
  const factory = (): RenderPort => {
    created++;
    return { post: (msg) => posted.push(msg), onResult: (cb) => (deliver = cb) };
  };
  return {
    factory,
    posted,
    created: () => created,
    answer: (index: number, html: string) => deliver({ id: posted[index]!.id, rendered: rendered(html) }),
    fail: (index: number, error: string) => deliver({ id: posted[index]!.id, error }),
  };
}

describe('createRenderer', () => {
  it('does not start the worker until something is rendered', async () => {
    const port = fakePort();
    const renderer = createRenderer(port.factory);
    expect(port.created()).toBe(0);
    const pending = renderer.render('a');
    port.answer(0, '<p>a</p>');
    expect((await pending)?.html).toBe('<p>a</p>');
    renderer.render('b');
    expect(port.created()).toBe(1);
  });

  it('resolves a superseded request with null, even when results arrive out of order', async () => {
    const port = fakePort();
    const renderer = createRenderer(port.factory);
    const first = renderer.render('one');
    const second = renderer.render('two');
    port.answer(1, '<p>two</p>');
    port.answer(0, '<p>one</p>');
    expect(await first).toBeNull();
    expect((await second)?.html).toBe('<p>two</p>');
  });

  it('completes a kept request without cancelling or being cancelled by screen renders', async () => {
    const port = fakePort();
    const renderer = createRenderer(port.factory);
    const screen = renderer.render('screen');
    const exported = renderer.render('export', { keep: true });
    port.answer(1, '<p>export</p>');
    port.answer(0, '<p>screen</p>');
    expect((await exported).html).toBe('<p>export</p>');
    expect((await screen)?.html).toBe('<p>screen</p>');

    const exported2 = renderer.render('export-2', { keep: true });
    const newerScreen = renderer.render('screen-2');
    port.answer(3, '<p>screen-2</p>');
    port.answer(2, '<p>export-2</p>');
    expect((await newerScreen)?.html).toBe('<p>screen-2</p>');
    expect((await exported2).html).toBe('<p>export-2</p>');
  });

  it('answers the same text again without asking the worker', async () => {
    const port = fakePort();
    const renderer = createRenderer(port.factory);
    const first = renderer.render('same');
    port.answer(0, '<p>same</p>');
    await first;
    expect((await renderer.render('same'))?.html).toBe('<p>same</p>');
    expect(port.posted).toHaveLength(1);
  });

  it('remembers several documents, so switching between them is instant', async () => {
    const port = fakePort();
    const renderer = createRenderer(port.factory);
    for (const [i, md] of ['a', 'b', 'c'].entries()) {
      const pending = renderer.render(md);
      port.answer(i, `<p>${md}</p>`);
      await pending;
    }
    expect((await renderer.render('a'))?.html).toBe('<p>a</p>');
    expect(port.posted).toHaveLength(3);
  });

  it('forgets the oldest documents beyond its limit', async () => {
    const port = fakePort();
    const renderer = createRenderer(port.factory, 2);
    for (const [i, md] of ['a', 'b', 'c'].entries()) {
      const pending = renderer.render(md);
      port.answer(i, `<p>${md}</p>`);
      await pending;
    }
    renderer.render('a');
    expect(port.posted).toHaveLength(4);
  });

  it('rejects when the worker reports a failure, and does not remember it', async () => {
    const port = fakePort();
    const renderer = createRenderer(port.factory);
    const pending = renderer.render('bad');
    port.fail(0, 'boom');
    await expect(pending).rejects.toThrow('boom');
    renderer.render('bad');
    expect(port.posted).toHaveLength(2);
  });
});
