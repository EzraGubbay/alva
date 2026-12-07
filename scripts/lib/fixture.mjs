// Deterministic Markdown documents for the benchmark: the same seed and size always give the same text.

const WORDS =
  'the of and a to in is that it for as with on by this be are from at or an which not have were their one all we can has there more if will other about when time these two may then into only some could new its over such our most after also made many must before through where much should well people down own just because good each those feel seem how high too place little world very still nation hand old life tell write become here show house both between need mean call develop under last right move thing general school never same another begin while number part turn real leave might want point form off child few small since against ask late home interest large person end open public follow during present without again hold govern around possible head consider word program problem however lead system set order eye plan run keep face fact group play stand increase early course change help line'.split(
    ' ',
  );
const HEBREW =
  'שלום עולם זהו משפט לדוגמה בעברית כדי לבדוק כיווניות של טקסט בתוך מסמך ארוך יותר עם נוסחאות וקוד משפט הוכחה הגדרה טענה למה מסקנה דוגמה הערה שאלה פונקציה רציפה סדרה מתכנסת מרחב וקטורי העתקה לינארית'.split(
    ' ',
  );
const MATH = ['x^2 + y^2 = z^2', 'e^{i\\pi} + 1 = 0', '\\alpha \\leq \\beta', '\\sum_{i=1}^{n} i', 'f(x) = \\frac{1}{x}'];
const DISPLAY = [
  '\\int_{0}^{\\infty} e^{-x^2} \\, dx = \\frac{\\sqrt{\\pi}}{2}',
  '\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}',
  '\\operatorname{KL}(p \\,\\|\\, q) = \\sum_x p(x) \\log \\frac{p(x)}{q(x)}',
];

/** A small seeded generator (mulberry32). */
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Markdown of at least `targetBytes` UTF-8 bytes (and at most 4096 more), mixing headings, prose, lists, a table,
 * code, inline and display math, and Hebrew paragraphs.
 */
export function makeMarkdown(seed, targetBytes) {
  const next = random(seed);
  const pick = (list) => list[Math.floor(next() * list.length)];
  const words = (list, count) => Array.from({ length: count }, () => pick(list)).join(' ');
  const decoration = () => {
    const roll = next();
    if (roll < 0.15) return ` **${words(WORDS, 2)}**`;
    if (roll < 0.3) return ` $${pick(MATH)}$`;
    if (roll < 0.38) return ` [${pick(WORDS)}](https://example.com/${pick(WORDS)})`;
    if (roll < 0.45) return ` \`${pick(WORDS)}()\``;
    return '';
  };
  const sentence = () => {
    const text = words(WORDS, 8 + Math.floor(next() * 14));
    return `${text[0].toUpperCase()}${text.slice(1)}${decoration()}.`;
  };
  const paragraph = () => Array.from({ length: 3 + Math.floor(next() * 4) }, sentence).join(' ');
  const blocks = [
    () => `## ${words(WORDS, 3 + Math.floor(next() * 3))}`,
    paragraph,
    paragraph,
    paragraph,
    () => Array.from({ length: 3 + Math.floor(next() * 4) }, () => `- ${sentence()}`).join('\n'),
    () => `$$\n${pick(DISPLAY)}\n$$`,
    () => `\`\`\`python\ndef ${pick(WORDS)}(${pick(WORDS)}):\n    return ${pick(WORDS)} * ${Math.floor(next() * 100)}\n\`\`\``,
    () =>
      `| ${pick(WORDS)} | ${pick(WORDS)} |\n|---|---|\n| ${pick(WORDS)} | $${pick(MATH)}$ |\n| ${pick(WORDS)} | ${Math.floor(next() * 1000)} |`,
    () => `${words(HEBREW, 12 + Math.floor(next() * 12))} $${pick(MATH)}$ ${words(HEBREW, 6)}.`,
    () => `> **Theorem:** ${sentence()}`,
  ];

  const parts = [`# ${words(WORDS, 4)}`];
  let bytes = Buffer.byteLength(parts[0]) + 1;
  // The first pass uses every kind of block once, so even a small document has them all.
  for (let i = 0; bytes < targetBytes || i < blocks.length; i++) {
    const block = i < blocks.length ? blocks[i]() : pick(blocks)();
    parts.push(block);
    bytes += Buffer.byteLength(block) + 2;
  }
  return `${parts.join('\n\n')}\n`;
}
