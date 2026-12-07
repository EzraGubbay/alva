import { splitFrontMatter } from './frontmatter';
import { renderMarkdown } from './markdown';

export interface Rendered {
  frontMatter: string | null;
  /** Not yet sanitised: it must go through `sanitize` before it enters the page. */
  html: string;
  hasMath: boolean;
  hasMermaid: boolean;
}

/** A whole file to HTML: front matter is cut off and returned as text, the rest goes through the pipeline. */
export async function renderDocument(md: string): Promise<Rendered> {
  const { frontMatter, body } = splitFrontMatter(md);
  const html = await renderMarkdown(body);
  return {
    frontMatter,
    html,
    hasMath: html.includes('class="math '),
    hasMermaid: html.includes('<pre class="mermaid"'),
  };
}
