/** Security and sanitization helpers for the offline showcase renderer. */

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif|avif|svg\+xml);base64,/i;
const SAFE_DATA_IMAGE_UTF8_RE = /^data:image\/svg\+xml(;charset=utf-8)?,/i;
const SAFE_DATA_AUDIO_RE = /^data:audio\/(wav|x-wav|mpeg|mp3|ogg|webm|aac|flac|mp4);base64,/i;
const SAFE_DATA_TEXT_RE = /^data:text\/(plain|markdown)(;charset=utf-8)?[,;]/i;
const SAFE_RELATIVE_RE = /^[a-zA-Z0-9._/-]+$/;
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Validate that a media URL is safe to bind to <img> or <audio> without script execution. */
export function isSafeMediaUrl(rawUrl: string): boolean {
  const url = rawUrl.trim();
  if (!url) return false;
  if (url.startsWith("blob:")) return true;
  if (SAFE_DATA_IMAGE_RE.test(url)) return true;
  if (SAFE_DATA_IMAGE_UTF8_RE.test(url)) return true;
  if (SAFE_DATA_AUDIO_RE.test(url)) return true;
  if (SAFE_DATA_TEXT_RE.test(url)) return true;
  if (!url.includes(":") && !url.includes("..") && !url.startsWith("//") && SAFE_RELATIVE_RE.test(url)) {
    return true;
  }
  return false;
}

/** Validate a link URL in Markdown so javascript:/data: URIs never become clickable anchors. */
export function isSafeLinkHref(rawHref: string): boolean {
  const href = rawHref.trim();
  if (!href) return false;
  if (href.startsWith("#")) return true;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/** Validate an accent color string to prevent CSS injection. */
export function sanitizeAccentColor(accent: string | undefined, fallback = "#a84f38"): string {
  if (!accent) return fallback;
  const trimmed = accent.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function appendInlineMarkdown(parent: Node, text: string): void {
  // Tokenize inline code, links, bold, and italic without ever parsing HTML.
  const tokenRe = /(`[^`]+`)|(\[[^\]]+\]\([^)]+\))|(\*\*[^*]+\*\*)|(\*[^*]+\*|_[^_]+_)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const token = match[0];

    if (token.startsWith("`") && token.endsWith("`")) {
      const code = document.createElement("code");
      code.textContent = token.slice(1, -1);
      parent.appendChild(code);
    } else if (token.startsWith("[")) {
      const splitIdx = token.indexOf("](");
      const label = token.slice(1, splitIdx);
      const href = token.slice(splitIdx + 2, -1).trim();
      if (isSafeLinkHref(href)) {
        const anchor = document.createElement("a");
        anchor.href = href;
        anchor.textContent = label;
        if (href.startsWith("http://") || href.startsWith("https://")) {
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer";
        }
        parent.appendChild(anchor);
      } else {
        const span = document.createElement("span");
        span.className = "sc-inert-link";
        span.textContent = label;
        parent.appendChild(span);
      }
    } else if (token.startsWith("**") && token.endsWith("**")) {
      const strong = document.createElement("strong");
      strong.textContent = token.slice(2, -2);
      parent.appendChild(strong);
    } else {
      const em = document.createElement("em");
      em.textContent = token.slice(1, -1);
      parent.appendChild(em);
    }

    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    parent.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

/**
 * Render Markdown into DOM nodes using createElement/createTextNode only.
 * Raw HTML tags and unsafe link schemes remain literal inert text.
 */
export function renderSafeMarkdown(markdown: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");

  let index = 0;
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const p = document.createElement("p");
    paragraphLines.forEach((line, lineIdx) => {
      if (lineIdx > 0) {
        p.appendChild(document.createElement("br"));
      }
      appendInlineMarkdown(p, line);
    });
    fragment.appendChild(p);
    paragraphLines = [];
  };

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      index++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      flushParagraph();
      const codeLines: string[] = [];
      index++;
      while (index < lines.length && !lines[index].trim().startsWith("```")) {
        codeLines.push(lines[index]);
        index++;
      }
      if (index < lines.length) index++;
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = codeLines.join("\n");
      pre.appendChild(code);
      fragment.appendChild(pre);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      flushParagraph();
      fragment.appendChild(document.createElement("hr"));
      index++;
      continue;
    }

    // Headings (# through ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushParagraph();
      const level = Math.min(4, headingMatch[1].length) + 1; // h2..h5 inside piece view
      const heading = document.createElement(`h${level}`);
      appendInlineMarkdown(heading, headingMatch[2]);
      fragment.appendChild(heading);
      index++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      flushParagraph();
      const quoteLines: string[] = [];
      while (index < lines.length && lines[index].trim().startsWith(">")) {
        quoteLines.push(lines[index].trim().replace(/^>\s?/, ""));
        index++;
      }
      const blockquote = document.createElement("blockquote");
      appendInlineMarkdown(blockquote, quoteLines.join(" "));
      fragment.appendChild(blockquote);
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      flushParagraph();
      const ul = document.createElement("ul");
      while (index < lines.length && /^[-*+]\s+/.test(lines[index].trim())) {
        const li = document.createElement("li");
        appendInlineMarkdown(li, lines[index].trim().replace(/^[-*+]\s+/, ""));
        ul.appendChild(li);
        index++;
      }
      fragment.appendChild(ul);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      flushParagraph();
      const ol = document.createElement("ol");
      while (index < lines.length && /^\d+\.\s+/.test(lines[index].trim())) {
        const li = document.createElement("li");
        appendInlineMarkdown(li, lines[index].trim().replace(/^\d+\.\s+/, ""));
        ol.appendChild(li);
        index++;
      }
      fragment.appendChild(ol);
      continue;
    }

    paragraphLines.push(line);
    index++;
  }

  flushParagraph();
  return fragment;
}
