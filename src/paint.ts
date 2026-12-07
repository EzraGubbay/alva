/** Wall-clock milliseconds, comparable with timestamps taken outside the page. */
export const epochNow = (): number => performance.timeOrigin + performance.now();

/**
 * Resolves once the next frame has been painted, with the time it happened. A task posted from inside an animation
 * frame callback runs right after that frame's style, layout and paint, which is as close to "on screen" as a page
 * can observe.
 */
export function afterNextPaint(): Promise<number> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve(epochNow());
      };
      channel.port2.postMessage(null);
    });
  });
}
