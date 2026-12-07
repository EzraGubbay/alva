import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterNextPaint, epochNow } from './paint';

const macrotask = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('afterNextPaint', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('resolves in a task after the next animation frame, not before it', async () => {
    let frame: FrameRequestCallback | undefined;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frame = cb;
      return 1;
    });
    const before = epochNow();
    let painted: number | undefined;
    void afterNextPaint().then((t) => {
      painted = t;
    });

    await macrotask();
    expect(painted).toBeUndefined();

    frame?.(0);
    expect(painted).toBeUndefined(); // still inside the frame callback: the frame has not been painted yet
    await macrotask();
    expect(painted).toBeGreaterThanOrEqual(before);
  });
});

describe('epochNow', () => {
  it('is wall-clock milliseconds', () => {
    expect(Math.abs(epochNow() - Date.now())).toBeLessThan(1000);
  });
});
