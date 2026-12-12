import Markdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

// Markdown for host-edited text (home text, dumpling rules, bingo challenges).
//
// Invariants:
//   K1. Raw HTML is never rendered: react-markdown escapes it (no rehype-raw), and
//       react-markdown's default URL filter drops javascript: and other unsafe links.
//   K2. Links open in a new tab with rel=noreferrer.
//   K3. `inline` (bingo squares, list rows) keeps only inline formatting: bold, italics,
//       strikethrough, code, links. Block syntax (headings, lists) is flattened to its text,
//       so a challenge can never break the grid layout.
//   K4. Single line breaks are kept (remark-breaks), matching the old plain-text behaviour;
//       bare URLs still become links (remark-gfm autolinks).

const components: Components = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
};
const INLINE = ['p', 'strong', 'em', 'del', 'code', 'a', 'br'];

export function Md({ text, inline, className }: { text: string; inline?: boolean; className?: string }) {
  const body = (
    <Markdown remarkPlugins={[remarkGfm, remarkBreaks]} components={inline ? { ...components, p: ({ children }) => <>{children}</> } : components}
      allowedElements={inline ? INLINE : undefined} unwrapDisallowed>
      {text}
    </Markdown>
  );
  return inline ? <span className={`md md-inline ${className ?? ''}`}>{body}</span> : <div className={`md ${className ?? ''}`}>{body}</div>;
}

/** One-line hint for admin text boxes. */
export const MD_HINT = 'Markdown works: **bold**, *italics*, [link text](https://…), "- " for a bullet list, "# " for a heading.';
