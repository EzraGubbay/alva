import DOMPurify from 'dompurify';

// The one inline style the pipeline writes itself: the indent of a line in an `algorithm` block.
const INDENT_STYLE = /^--indent:\s*\d+$/;

const purifier = DOMPurify(window);

purifier.addHook('uponSanitizeElement', (node) => {
  // A task list's checkbox is the only form control a document may show.
  if (node instanceof HTMLInputElement && node.type !== 'checkbox') node.remove();
});

purifier.addHook('uponSanitizeAttribute', (_node, data) => {
  if (data.attrName === 'style' && !INDENT_STYLE.test(data.attrValue.trim())) data.keepAttr = false;
});

purifier.addHook('afterSanitizeAttributes', (node) => {
  if (node instanceof HTMLInputElement) node.disabled = true;
});

/**
 * Makes rendered HTML safe to put in the page: no scripts, styles, frames, forms or event handlers. Ids are
 * prefixed with `user-content-`, so a heading can never collide with one of the app's own elements.
 */
export function sanitize(html: string): string {
  return purifier.sanitize(html, {
    FORBID_TAGS: [
      'style', 'script', 'iframe', 'frame', 'frameset', 'form', 'button', 'textarea', 'select', 'option',
      'object', 'embed', 'link', 'meta', 'base', 'dialog',
    ],
    SANITIZE_NAMED_PROPS: true,
  });
}

/** The id an element ends up with after sanitising, for a `#fragment` link. */
export const anchorId = (fragment: string): string => `user-content-${fragment}`;
