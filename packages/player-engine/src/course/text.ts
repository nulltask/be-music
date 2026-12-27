/**
 * Decodes a course file's bytes. A byte-order mark wins, then an XML `encoding` declaration, then strict UTF-8, and
 * Shift_JIS last: LR2's tools wrote `.lr2crs` files in the system code page.
 */
export function decodeCourseText(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const declared = /<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)["']/iu.exec(head)?.[1]?.toLowerCase();
  if (declared !== undefined) {
    try {
      return new TextDecoder(declared).decode(bytes);
    } catch {
      // An encoding the runtime does not know: fall through to detection.
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

/** A parsed XML element: its name, its child elements and its own text (entities decoded, CDATA kept verbatim). */
export interface CourseXMLElement {
  name: string;
  children: CourseXMLElement[];
  text: string;
}

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ['lt', '<'],
  ['gt', '>'],
  ['amp', '&'],
  ['quot', '"'],
  ['apos', "'"],
]);

/**
 * Decodes the character references of XML text or an HTML attribute: the numeric ones and the five names XML defines,
 * in any case as HTML writes some of them. One that names no character (a number past U+10FFFF, an unknown name) stays
 * as written.
 */
export function decodeCharacterReferences(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/giu, (reference, body: string) => {
    const name = body.toLowerCase();
    if (!name.startsWith('#')) return ENTITIES.get(name) ?? reference;
    const code = name.startsWith('#x') ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : reference;
  });
}

/** Closes the innermost open element called `name` and everything open inside it, if there is one. */
function closeElement(stack: CourseXMLElement[], name: string): void {
  let at = stack.length - 1;
  while (at > 0 && stack[at]!.name !== name) at -= 1;
  if (at > 0) stack.length = at;
}

/**
 * A small, tolerant XML reader for course files: elements, text, entities, CDATA, comments and processing
 * instructions. Attributes are skipped (no course format uses them). Returns the root element, or `undefined` when
 * the text holds none. An unclosed element is closed by its parent's end tag, by the start of the next element of its
 * own name (no course format nests an element in another of its name, so the next `<course>` is a sibling), or at the
 * end of the text.
 */
export function parseCourseXML(text: string): CourseXMLElement | undefined {
  const root: CourseXMLElement = { name: '', children: [], text: '' };
  const stack: CourseXMLElement[] = [root];
  let index = 0;
  while (index < text.length) {
    const open = text.indexOf('<', index);
    const top = stack[stack.length - 1]!;
    if (open < 0) {
      top.text += decodeCharacterReferences(text.slice(index));
      break;
    }
    top.text += decodeCharacterReferences(text.slice(index, open));
    if (text.startsWith('<!--', open)) {
      const end = text.indexOf('-->', open + 4);
      index = end < 0 ? text.length : end + 3;
    } else if (text.startsWith('<![CDATA[', open)) {
      const end = text.indexOf(']]>', open + 9);
      top.text += text.slice(open + 9, end < 0 ? text.length : end);
      index = end < 0 ? text.length : end + 3;
    } else if (text[open + 1] === '?' || text[open + 1] === '!') {
      const end = text.indexOf('>', open);
      index = end < 0 ? text.length : end + 1;
    } else {
      const end = text.indexOf('>', open);
      if (end < 0) break;
      const tag = text.slice(open + 1, end).trim();
      index = end + 1;
      if (tag.startsWith('/')) {
        const name = tag.slice(1).trim();
        // Close up to the matching element; a stray close tag is ignored.
        closeElement(stack, name);
        continue;
      }
      const selfClosing = tag.endsWith('/');
      const name = /^[^\s/]+/u.exec(tag)?.[0] ?? '';
      const element: CourseXMLElement = { name, children: [], text: '' };
      closeElement(stack, name);
      stack[stack.length - 1]!.children.push(element);
      if (!selfClosing) stack.push(element);
    }
  }
  return root.children[0];
}
