/** The type argument that starts at `start`, up to the `>` that closes it. */
function typeArgument(source: string, start: number): string {
  let depth = 1;
  let end = start;
  while (end < source.length && depth > 0) {
    const character = source[end];
    if (character === '<') depth += 1;
    else if (character === '>' && source[end - 1] !== '=') depth -= 1;
    end += 1;
  }
  return source.slice(start, end - 1);
}

/**
 * The database columns that a source file types by hand, as `string` or `number`, in the rows of its raw queries: in
 * the type argument of `all`, `first` or `batch`, and wherever a `snake_case` name, which only a row has, is typed.
 * Such a type goes on compiling when the column is renamed, dropped or made nullable.
 */
export function handTypedColumns(source: string, columns: ReadonlySet<string>): string[] {
  const found = new Set<string>();
  const collect = (text: string, applies: (name: string) => boolean) => {
    for (const [, name] of text.matchAll(/\b(\w+)\??:\s*(?:string|number)\b/g))
      if (columns.has(name!) && applies(name!)) found.add(name!);
  };
  for (const match of source.matchAll(/\.(?:all|first|batch)</g))
    collect(typeArgument(source, match.index + match[0].length), () => true);
  collect(source, (name) => name.includes('_'));
  return [...found];
}
