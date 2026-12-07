import { describe, expect, it } from 'vitest';
import { reportProblem } from './check.mjs';

const expected = { title: 'a-50k.md', docBytes: 50_009, via: ['boot', 'queue'], t0: 1000 };
const good = {
  js: {
    title: 'a-50k.md',
    docBytes: 50_009,
    via: 'boot',
    painted: 1500,
    fontLoaded: true,
    visibility: 'visible',
    layout: { view: 'reading', styled: true, scrollable: true },
  },
};
const withJs = (changes) => ({ js: { ...good.js, ...changes } });

describe('reportProblem', () => {
  it('accepts the report that answers the request', () => {
    expect(reportProblem(good, expected)).toBeNull();
  });

  it('rejects the report of an empty window', () => {
    expect(reportProblem(withJs({ title: 'Alva', docBytes: 0 }), expected)).toMatch(/"Alva", expected "a-50k.md"/);
  });

  it('rejects a late report for the other file', () => {
    expect(reportProblem(withJs({ title: 'b-50k.md' }), expected)).toMatch(/"b-50k.md"/);
  });

  it('rejects a document of the wrong size', () => {
    expect(reportProblem(withJs({ docBytes: 12 }), expected)).toMatch(/12 bytes, expected 50009/);
  });

  it('rejects a report that came by the wrong route', () => {
    expect(reportProblem(withJs({ via: 'event' }), expected)).toMatch(/delivered by event, expected boot or queue/);
  });

  it('rejects a paint from before the request', () => {
    expect(reportProblem(withJs({ painted: 900 }), expected)).toMatch(/before the request/);
  });

  it('rejects text painted without the reading font', () => {
    expect(reportProblem(withJs({ fontLoaded: false }), expected)).toMatch(/font/);
  });

  it('rejects a window that was not visible', () => {
    expect(reportProblem(withJs({ visibility: 'hidden' }), expected)).toMatch(/hidden/);
  });

  it('rejects a view whose styles were not applied', () => {
    expect(reportProblem(withJs({ layout: { view: 'raw', styled: false, scrollable: false } }), expected)).toMatch(/styles/);
    expect(reportProblem(withJs({ layout: { view: 'reading', styled: true, scrollable: false } }), expected)).toMatch(/styles/);
    expect(reportProblem(withJs({ layout: undefined }), expected)).toMatch(/styles/);
  });

  it('rejects a line with no page report', () => {
    expect(reportProblem({ rust: {} }, expected)).toMatch(/no page/);
  });
});
