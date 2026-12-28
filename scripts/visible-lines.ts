// JAR-054: the merge gates read what the reviewer sees in the PR body. Each one
// stripped `<!-- ... -->` with its own regex, so a comment left open or a link
// definition (`[//]: # "..."`) still counted. The body is rendered instead, and
// only the text that reaches the page counts, whatever hides the rest.

import { parseInteger } from '../src/utils/parse.js';

export interface VisibleLine {
  /** The text as shown, with the `- ` of a list item and the backticks of inline code. */
  text: string;
  /** The level of the heading the line is in, if any. */
  heading?: number;
  /** Whether the line is in a code block. */
  code: boolean;
}

/** The elements that start and end a line; any other, such as `<a>` or the `<T>` of a type, runs in the line. */
const BLOCKS = new Set(
  'h1 h2 h3 h4 h5 h6 p div br hr ul ol li blockquote pre table thead tbody tr th td details summary'.split(' '),
);
/**
 * The elements whose content HTML does not lay out as text. GitHub drops any
 * other tag it does not know and shows its text, so an unknown one hides nothing.
 */
const NOT_TEXT = new Set(
  ('script style template title head textarea select option datalist iframe object noscript noembed noframes ' +
    'xmp plaintext audio video canvas svg math dialog').split(' '),
);
/** The elements with no end tag. */
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const BULLET = '- ';

/** A GitHub footnote (`[^1]: text`), hidden when nothing refers to it. The renderer does not know it. */
const FOOTNOTE_DEFINITION = /^([\s>*+-]*)(\[\^[^\]\s]+\]:)/gm;
const FOOTNOTE_LINE = /^[\s>*+-]*\[\^[^\]\s]+\]:/;

const ENTITIES = new Map([['&lt;', '<'], ['&gt;', '>'], ['&quot;', '"'], ['&amp;', '&']]);

/** The renderer leaves only the four above; any other comes from raw HTML and, like `&nbsp;`, is not a word. */
const decode = (text: string): string =>
  text.replaceAll(/&(?:#x?[\da-f]+|[a-z][\da-z]*);/gi, (entity) => ENTITIES.get(entity) ?? ' ');

/** The lines of a PR body that a reader of the rendered page sees. */
export function visibleLines(body: string): VisibleLine[] {
  const lines: VisibleLine[] = [];
  let text = '';
  let hidden = 0;
  let pre = 0;
  let heading: number | undefined;
  const endLine = (): void => {
    // A bullet waits for the paragraph of its item.
    if (text === BULLET) return;
    if (text !== '') lines.push({ text: decode(text), heading, code: pre > 0 });
    text = '';
  };
  const append = (more: string): void => {
    const [first, ...rest] = more.split(/\r?\n/);
    text += first;
    for (const next of rest) {
      endLine();
      text += next;
    }
  };

  // Escaped, a footnote reaches the page as a line of text instead of a link definition.
  const html = Bun.markdown.html(body.replace(FOOTNOTE_DEFINITION, '$1\\$2'));
  new HTMLRewriter()
    .on('*', {
      element(element) {
        const tag = element.tagName;
        if (BLOCKS.has(tag)) endLine();
        if (VOID.has(tag)) return;
        const hides = NOT_TEXT.has(tag) || element.hasAttribute('hidden');
        const level = /^h[1-6]$/.test(tag) ? parseInteger(tag.slice(1)) : undefined;
        const mark = tag === 'code' && pre === 0 && hidden === 0 ? '`' : '';
        if (hides) hidden++;
        if (tag === 'pre') pre++;
        if (level !== undefined) heading = level;
        text += mark;
        if (tag === 'li' && hidden === 0) text = BULLET;
        element.onEndTag(() => {
          text += mark;
          if (BLOCKS.has(tag)) endLine();
          if (tag === 'li') text = '';
          if (hides) hidden--;
          if (tag === 'pre') pre--;
          if (level !== undefined) heading = undefined;
        });
      },
    })
    .onDocument({
      text(chunk) {
        if (hidden === 0) append(chunk.text);
      },
    })
    .transform(html);
  endLine();
  return withoutFootnotes(lines);
}

/** Drops each footnote up to the next heading: what is indented under it hides with it. */
function withoutFootnotes(lines: readonly VisibleLine[]): VisibleLine[] {
  let inFootnote = false;
  return lines.filter((line) => {
    if (line.heading !== undefined) inFootnote = false;
    else if (!line.code && FOOTNOTE_LINE.test(line.text)) inFootnote = true;
    return !inFootnote;
  });
}
