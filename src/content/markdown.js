// Minimal, dependency-free Markdown renderer for the translation popup.
// Builds DOM nodes with createElement/textContent only, so untrusted content
// is never parsed as HTML.

const INLINE_PATTERN = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]*\]\([^)\n]+\))/;
const LINK_PATTERN = /^\[([^\]]*)\]\(([^)\n]+)\)$/;

const STYLES = {
  heading: "margin:8px 0 4px;font-weight:600;color:#89b4fa;",
  paragraph: "margin:0 0 6px;",
  list: "margin:4px 0 6px;padding-left:20px;",
  listItem: "margin:2px 0;",
  codeBlock: "background:#11111b;border:1px solid #45475a;border-radius:6px;padding:8px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,monospace;font-size:12px;margin:4px 0 6px;white-space:pre-wrap;color:#cdd6f4;",
  inlineCode: "background:#313244;border-radius:4px;padding:1px 4px;font-family:ui-monospace,SFMono-Regular,monospace;font-size:12px;color:#a6e3a1;",
  blockquote: "border-left:3px solid #6c7086;margin:4px 0 6px;padding:2px 8px;color:#a6adc8;",
  link: "color:#89b4fa;",
  strong: "color:#f9e2af;",
};

const HEADING_SIZES = ["1.4em", "1.25em", "1.15em", "1.05em", "1em", "1em"];

function isFence(line) {
  return /^```/.test(line);
}

function isBlockStart(line) {
  return (
    isFence(line) ||
    /^#{1,6}\s+/.test(line) ||
    /^>\s?/.test(line) ||
    /^\s*[-*+]\s+/.test(line) ||
    /^\s*\d+[.)]\s+/.test(line)
  );
}

function appendInline(parent, text, doc) {
  let remaining = String(text ?? "");

  while (remaining.length > 0) {
    const match = INLINE_PATTERN.exec(remaining);

    if (!match) {
      parent.appendChild(doc.createTextNode(remaining));
      return;
    }

    if (match.index > 0) {
      parent.appendChild(doc.createTextNode(remaining.slice(0, match.index)));
    }

    const token = match[0];

    if (match[1]) {
      const code = doc.createElement("code");
      code.style.cssText = STYLES.inlineCode;
      code.textContent = token.slice(1, -1);
      parent.appendChild(code);
    } else if (match[2] || match[3]) {
      const emphasis = doc.createElement(match[2] ? "strong" : "em");
      emphasis.style.cssText = match[2] ? STYLES.strong : "color:#cdd6f4;";
      appendInline(emphasis, match[2] ? token.slice(2, -2) : token.slice(1, -1), doc);
      parent.appendChild(emphasis);
    } else {
      const [, linkText, url] = LINK_PATTERN.exec(token);

      // Empty-text links (e.g. "[](#install)" permalinks) carry no content
      if (linkText) {
        const anchor = doc.createElement("a");
        anchor.style.cssText = STYLES.link;
        anchor.textContent = linkText;

        if (/^https:\/\//i.test(url)) {
          anchor.href = url;
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer";
        }

        parent.appendChild(anchor);
      }
    }

    remaining = remaining.slice(match.index + token.length);
  }
}

function createBlock(tagName, text, style, doc) {
  const el = doc.createElement(tagName);
  el.style.cssText = style;
  appendInline(el, text, doc);
  return el;
}

function createHeading(level, text, doc) {
  const heading = doc.createElement(`h${level}`);
  heading.style.cssText = `${STYLES.heading}font-size:${HEADING_SIZES[level - 1]};`;
  appendInline(heading, text, doc);
  return heading;
}

function createList(tagName, items, doc) {
  const list = doc.createElement(tagName);
  list.style.cssText = STYLES.list;

  for (const item of items) {
    const li = doc.createElement("li");
    li.style.cssText = STYLES.listItem;
    appendInline(li, item, doc);
    list.appendChild(li);
  }

  return list;
}

function createParagraph(text, doc) {
  return createBlock("p", text, STYLES.paragraph, doc);
}

// Lightweight syntax coloring for code blocks: comments, strings, keywords, numbers
const CODE_TOKEN_PATTERN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(const|let|var|function|return|if|else|for|while|import|export|from|class|new|await|async|true|false|null|undefined|def|print|try|catch|throw|switch|case|break|continue|typeof|instanceof|in|of|do|yield|static)\b|\b(\d+(?:\.\d+)?)\b/g;

const TOKEN_STYLES = {
  comment: "color:#6c7086;font-style:italic;",
  string: "color:#a6e3a1;",
  keyword: "color:#cba6f7;",
  number: "color:#fab387;",
};

function appendHighlightedCode(parent, code, doc) {
  let lastIndex = 0;

  for (const match of code.matchAll(CODE_TOKEN_PATTERN)) {
    if (match.index > lastIndex) {
      parent.appendChild(doc.createTextNode(code.slice(lastIndex, match.index)));
    }

    const [token, comment, string, keyword] = match;
    const span = doc.createElement("span");
    span.style.cssText = comment
      ? TOKEN_STYLES.comment
      : string
        ? TOKEN_STYLES.string
        : keyword
          ? TOKEN_STYLES.keyword
          : TOKEN_STYLES.number;
    span.textContent = token;
    parent.appendChild(span);
    lastIndex = match.index + token.length;
  }

  if (lastIndex < code.length) {
    parent.appendChild(doc.createTextNode(code.slice(lastIndex)));
  }
}

function createCodeBlock(code, doc) {
  const pre = doc.createElement("pre");
  pre.style.cssText = STYLES.codeBlock;
  const codeEl = doc.createElement("code");
  appendHighlightedCode(codeEl, code, doc);
  pre.appendChild(codeEl);
  return pre;
}

/**
 * Renders a Markdown string as a DocumentFragment.
 * Supported: headings, unordered/ordered lists, fenced code, inline code,
 * bold, italic, links and paragraphs.
 *
 * @param {string} markdown Raw Markdown text.
 * @param {Document} [doc] Document used to create nodes (injectable for tests).
 * @returns {DocumentFragment}
 */
export function renderMarkdown(markdown, doc = document) {
  const fragment = doc.createDocumentFragment();
  const lines = String(markdown ?? "").split(/\r?\n/);
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index++;
      continue;
    }

    if (isFence(line)) {
      const codeLines = [];
      index++;

      while (index < lines.length && !isFence(lines[index])) {
        codeLines.push(lines[index]);
        index++;
      }

      index++; // skip the closing fence
      fragment.appendChild(createCodeBlock(codeLines.join("\n"), doc));
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);

    if (heading) {
      fragment.appendChild(createHeading(heading[1].length, heading[2], doc));
      index++;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines = [];

      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^>\s?/, ""));
        index++;
      }

      fragment.appendChild(createBlock("blockquote", quoteLines.join(" "), STYLES.blockquote, doc));
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];

      while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*[-*+]\s+/, ""));
        index++;
      }

      fragment.appendChild(createList("ul", items, doc));
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = [];

      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*\d+[.)]\s+/, ""));
        index++;
      }

      fragment.appendChild(createList("ol", items, doc));
      continue;
    }

    // Paragraph: consume consecutive plain lines until a blank line or block start
    const paragraphLines = [];

    while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index])) {
      paragraphLines.push(lines[index].trim());
      index++;
    }

    fragment.appendChild(createParagraph(paragraphLines.join(" "), doc));
  }

  return fragment;
}

/**
 * Converts Markdown into plain, speakable text for TTS: strips all markup
 * (headings markers, emphasis, code fences, link URLs) and separates blocks
 * and list items with newlines so the voice pauses naturally.
 *
 * @param {string} markdown Raw Markdown text.
 * @param {Document} [doc] Document used to create nodes (injectable for tests).
 * @returns {string}
 */
export function markdownToSpeechText(markdown, doc = document) {
  const fragment = renderMarkdown(markdown, doc);
  const parts = [];

  for (const node of fragment.childNodes) {
    if (node.nodeType !== 1) continue;

    if (node.tagName === "UL" || node.tagName === "OL") {
      for (const item of node.children) {
        parts.push(item.textContent);
      }
    } else {
      parts.push(node.textContent);
    }
  }

  return parts.filter(Boolean).join("\n").trim();
}
