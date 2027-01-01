/** The public profile form takes one HTTPS URL per line, in display order. */
export function parseProfileLinks(text: string): string[] | 'tooMany' | 'invalid' {
  const links = text
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (links.length > 8) return 'tooMany';
  for (const link of links) {
    if (link.length > 2048 || !/^https:\/\/[^/?#]/.test(link) || /[\s\\]/.test(link)) return 'invalid';
    try {
      const url = new URL(link);
      if (url.username || url.password) return 'invalid';
    } catch {
      return 'invalid';
    }
  }
  return links;
}
