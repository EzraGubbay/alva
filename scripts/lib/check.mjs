/**
 * Why a report cannot be the answer to the open that was just requested, or null when it is. The log is shared by
 * every open of a session, so the next line is not necessarily ours: it may be an empty window, a late report from
 * an earlier run, or a paint that came by another route than the one being measured.
 *
 * `expected`: { title, docBytes, via: string[], t0 }.
 */
export function reportProblem(report, expected) {
  const js = report.js;
  if (!js) return 'the line has no page report';
  if (js.title !== expected.title) return `report is for "${js.title}", expected "${expected.title}"`;
  if (js.docBytes !== expected.docBytes) return `document is ${js.docBytes} bytes, expected ${expected.docBytes}`;
  if (!expected.via.includes(js.via)) return `delivered by ${js.via}, expected ${expected.via.join(' or ')}`;
  if (!(js.painted >= expected.t0)) return 'painted before the request was made';
  if (js.fontLoaded !== true) return 'the reading font was not loaded';
  if (js.visibility !== 'visible') return `the window was ${js.visibility}`;
  if (js.layout?.scroller !== 'flex' || js.layout?.scrollable !== true) {
    return 'the editor styles were not applied (the document does not scroll)';
  }
  return null;
}
