import React from 'react';

const WORD_CHAR_RE = /[A-Za-z0-9_]/;

function isWordBoundaryBefore(text: string, index: number): boolean {
  if (index === 0) return true;
  return !WORD_CHAR_RE.test(text[index - 1]);
}

function isWordBoundaryAfter(text: string, index: number): boolean {
  if (index >= text.length) return true;
  return !WORD_CHAR_RE.test(text[index]);
}

function findClosingDouble(text: string, start: number, marker: string, checkWordBoundary: boolean): number {
  const lineEnd = text.indexOf('\n', start);
  const limit = lineEnd === -1 ? text.length : lineEnd;

  for (let j = start; j <= limit - marker.length; j++) {
    if (text.startsWith(marker, j)) {
      if (j > start && !/\s/.test(text[j - 1])) {
        if (!checkWordBoundary || isWordBoundaryAfter(text, j + marker.length)) {
          return j;
        }
      }
    }
  }
  return -1;
}

function findClosingSingle(text: string, start: number, char: string, checkWordBoundary: boolean): number {
  const lineEnd = text.indexOf('\n', start);
  const limit = lineEnd === -1 ? text.length : lineEnd;

  for (let j = start; j < limit; j++) {
    if (text[j] === char) {
      // Skip double markers like ** or __ unless this is the trailing * of ***
      if (text[j + 1] === char) {
        j++;
        continue;
      }
      if (j > start && !/\s/.test(text[j - 1])) {
        if (!checkWordBoundary || isWordBoundaryAfter(text, j + 1)) {
          return j;
        }
      }
    }
  }
  return -1;
}

/**
 * Parses lightweight inline markdown (*italics*, **bold**, ***bold italic***,
 * _italics_, __bold__, ~~strikethrough~~, `code`) into React nodes while
 * preserving whitespace, newlines, and literal angle-bracket tags like <giggle>.
 */
export function renderFormattedChatText(text: string, keyPrefix = 'fmt'): React.ReactNode {
  if (!text) return text;

  const nodes: React.ReactNode[] = [];
  let plainStart = 0;
  let i = 0;
  let nodeIdx = 0;

  const pushPlain = (end: number) => {
    if (end > plainStart) {
      nodes.push(text.slice(plainStart, end));
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Inline code `...`
    if (ch === '`') {
      const lineEnd = text.indexOf('\n', i + 1);
      const limit = lineEnd === -1 ? text.length : lineEnd;
      const closeIdx = text.indexOf('`', i + 1);
      if (closeIdx !== -1 && closeIdx < limit && closeIdx > i + 1) {
        pushPlain(i);
        nodes.push(
          <code
            key={`${keyPrefix}-${nodeIdx++}`}
            className="px-1 py-0.5 rounded bg-black/30 font-mono text-[11px]"
          >
            {text.slice(i + 1, closeIdx)}
          </code>
        );
        i = closeIdx + 1;
        plainStart = i;
        continue;
      }
    }

    // ***bold italic*** or ___bold italic___
    if (
      (text.startsWith('***', i) || (text.startsWith('___', i) && isWordBoundaryBefore(text, i))) &&
      i + 3 < text.length &&
      !/\s/.test(text[i + 3])
    ) {
      const marker = text.slice(i, i + 3);
      const closeIdx = findClosingDouble(text, i + 3, marker, marker === '___');
      if (closeIdx !== -1) {
        pushPlain(i);
        const inner = text.slice(i + 3, closeIdx);
        nodes.push(
          <strong key={`${keyPrefix}-${nodeIdx++}`} className="font-bold">
            <em className="italic">{renderFormattedChatText(inner, `${keyPrefix}-${nodeIdx}`)}</em>
          </strong>
        );
        i = closeIdx + 3;
        plainStart = i;
        continue;
      }
    }

    // **bold** or __bold__
    if (
      (text.startsWith('**', i) || (text.startsWith('__', i) && isWordBoundaryBefore(text, i))) &&
      i + 2 < text.length &&
      !/\s/.test(text[i + 2]) &&
      text[i + 2] !== text[i]
    ) {
      const marker = text.slice(i, i + 2);
      const closeIdx = findClosingDouble(text, i + 2, marker, marker === '__');
      if (closeIdx !== -1) {
        pushPlain(i);
        const inner = text.slice(i + 2, closeIdx);
        nodes.push(
          <strong key={`${keyPrefix}-${nodeIdx++}`} className="font-bold">
            {renderFormattedChatText(inner, `${keyPrefix}-${nodeIdx}`)}
          </strong>
        );
        i = closeIdx + 2;
        plainStart = i;
        continue;
      }
    }

    // ~~strikethrough~~
    if (text.startsWith('~~', i) && i + 2 < text.length && !/\s/.test(text[i + 2]) && text[i + 2] !== '~') {
      const closeIdx = findClosingDouble(text, i + 2, '~~', false);
      if (closeIdx !== -1) {
        pushPlain(i);
        const inner = text.slice(i + 2, closeIdx);
        nodes.push(
          <del key={`${keyPrefix}-${nodeIdx++}`} className="line-through opacity-80">
            {renderFormattedChatText(inner, `${keyPrefix}-${nodeIdx}`)}
          </del>
        );
        i = closeIdx + 2;
        plainStart = i;
        continue;
      }
    }

    // *italic* or _italic_
    if (
      ((ch === '*' && text[i + 1] !== '*') ||
        (ch === '_' && text[i + 1] !== '_' && isWordBoundaryBefore(text, i))) &&
      i + 1 < text.length &&
      !/\s/.test(text[i + 1])
    ) {
      const closeIdx = findClosingSingle(text, i + 1, ch, ch === '_');
      if (closeIdx !== -1) {
        pushPlain(i);
        const inner = text.slice(i + 1, closeIdx);
        nodes.push(
          <em key={`${keyPrefix}-${nodeIdx++}`} className="italic">
            {renderFormattedChatText(inner, `${keyPrefix}-${nodeIdx}`)}
          </em>
        );
        i = closeIdx + 1;
        plainStart = i;
        continue;
      }
    }

    i++;
  }

  pushPlain(text.length);
  return nodes.length === 1 ? nodes[0] : nodes;
}
