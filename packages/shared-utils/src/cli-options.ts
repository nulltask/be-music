/** An option without a value. The switches of one entry are shown together: `--audio / --no-audio`. */
export interface CLISwitch<Args> {
  readonly switches: Readonly<Record<string, (args: Args) => void>>;
  readonly help?: string | readonly string[];
}

/** An option with a value, given as `--name value` or `--name=value`. */
export interface CLIValueOption<Args> {
  /** Every spelling, the one to use first. */
  readonly names: readonly string[];
  /** The value as the usage shows it: `<path>`. */
  readonly value: string;
  /** What a value has to be, for the error where there is none: `a path`. */
  readonly expects: string;
  /** Stores the value, or throws for one that it does not take. `name` is the spelling the user chose. */
  readonly read: (args: Args, value: string, name: string) => void;
  readonly help?: string | readonly string[];
}

/** An option an earlier version had. Naming it is an error that says why. */
export interface CLIRemovedOption {
  readonly names: readonly string[];
  readonly removed: string;
}

/**
 * One line of a CLI's options. The parser, the checks and the usage all read the same table, so an option cannot be
 * parsed and missing from the usage, and one the table does not have is an error. An entry without `help` is left out
 * of the usage on purpose.
 */
export type CLIOption<Args> = CLISwitch<Args> | CLIValueOption<Args> | CLIRemovedOption;

export interface CLIOptionSection<Args> {
  readonly title: string;
  readonly options: readonly CLIOption<Args>[];
}

export interface CLIOptionsResult {
  /** What is not an option, in order. At most as many as the CLI takes. */
  readonly positional: readonly string[];
  /** Every option the user gave, as spelled. */
  readonly given: ReadonlySet<string>;
}

/**
 * Reads `rawArgs` into `args`. Throws for an option the table does not have, for a value that is missing or that its
 * option does not take, and for more than `maxPositional` other arguments. After `--` nothing is an option.
 */
export function parseCLIOptions<Args>(
  rawArgs: readonly string[],
  sections: readonly CLIOptionSection<Args>[],
  args: Args,
  maxPositional: number,
): CLIOptionsResult {
  const options = new Map<string, CLIOption<Args>>();
  for (const { options: listed } of sections)
    for (const option of listed) for (const name of namesOf(option)) options.set(name, option);
  const positional: string[] = [];
  const given = new Set<string>();
  let ended = false;
  for (let index = 0; index < rawArgs.length; index += 1) {
    const token = rawArgs[index]!;
    if (!ended && token === '--') {
      ended = true;
      continue;
    }
    if (ended || !token.startsWith('-') || token === '-') {
      if (positional.length >= maxPositional) throw new Error(`Unexpected argument "${token}"`);
      positional.push(token);
      continue;
    }
    const equals = token.startsWith('--') ? token.indexOf('=') : -1;
    const name = equals < 0 ? token : token.slice(0, equals);
    const option = options.get(name);
    if (option === undefined) throw new Error(`Unknown option "${name}"`);
    if ('removed' in option) throw new Error(`${name} is no longer supported; ${option.removed}`);
    given.add(name);
    if ('switches' in option) {
      if (equals >= 0) throw new Error(`${name} takes no value`);
      option.switches[name]!(args);
      continue;
    }
    let value: string | undefined;
    if (equals >= 0) value = token.slice(equals + 1);
    // The next option is not a value. One that looks like an option can be given with `=`.
    else if (rawArgs[index + 1]?.startsWith('--') === false) value = rawArgs[(index += 1)];
    if (value === undefined || value === '') throw new Error(`${name} expects ${option.expects}`);
    option.read(args, value, name);
  }
  return { positional, given };
}

function namesOf<Args>(option: CLIOption<Args>): readonly string[] {
  return 'switches' in option ? Object.keys(option.switches) : option.names;
}

/** The column the descriptions start at. */
const HELP_COLUMN = 28;

/** The lines of the usage for `sections`, a blank line before each. */
export function describeCLIOptions<Args>(sections: readonly CLIOptionSection<Args>[]): string[] {
  const lines: string[] = [];
  for (const { title, options } of sections) {
    const shown = options.flatMap((option) => {
      if ('removed' in option || option.help === undefined) return [];
      const help = typeof option.help === 'string' ? [option.help] : option.help;
      const names = 'switches' in option ? namesOf(option).join(' / ') : `${option.names.join(', ')} ${option.value}`;
      const label = `  ${names}`;
      const [first, ...rest] = help.map((line) => ' '.repeat(HELP_COLUMN) + line);
      return label.length < HELP_COLUMN
        ? [label.padEnd(HELP_COLUMN) + help[0]!, ...rest]
        : [label, ...(first === undefined ? [] : [first]), ...rest];
    });
    if (shown.length > 0) lines.push('', title, ...shown);
  }
  return lines;
}

export interface CLINumberLimits {
  readonly integer?: boolean;
  /** The smallest value. */
  readonly min?: number;
  /** The largest value. */
  readonly max?: number;
  /** A value has to be greater than this. */
  readonly above?: number;
}

/** The number `raw` spells out. Throws, naming the option or argument `name`, for anything else or outside `limits`. */
export function parseCLINumber(raw: string, name: string, { integer, min, max, above }: CLINumberLimits = {}): number {
  const value = raw.trim() === '' ? Number.NaN : Number(raw);
  if (!Number.isFinite(value) || (integer === true && !Number.isInteger(value)))
    throw new Error(`${name} expects ${integer === true ? 'an integer' : 'a numeric'} value`);
  if (min !== undefined && max !== undefined && (value < min || value > max))
    throw new Error(`${name} must be between ${min} and ${max}`);
  if (min !== undefined && value < min) throw new Error(`${name} must be at least ${min}`);
  if (max !== undefined && value > max) throw new Error(`${name} must be at most ${max}`);
  if (above !== undefined && value <= above) throw new Error(`${name} must be greater than ${above}`);
  return value;
}

/** The members of `Args` that hold a value of type `Value`. */
type MemberOf<Args, Value> = {
  [Name in keyof Args]-?: Value extends Args[Name] ? Name : never;
}[keyof Args];

/** An option whose number is stored as `member`. */
export function cliNumberOption<Args>(
  names: string | readonly string[],
  value: string,
  member: MemberOf<Args, number>,
  help: string | readonly string[] | undefined,
  limits: CLINumberLimits = {},
): CLIValueOption<Args> {
  return {
    names: typeof names === 'string' ? [names] : names,
    value,
    expects: limits.integer === true ? 'an integer value' : 'a numeric value',
    read: (args, raw, name) => void ((args[member] as number) = parseCLINumber(raw, name, limits)),
    ...(help === undefined ? {} : { help }),
  };
}

/** An option whose path is stored as `member`. */
export function cliPathOption<Args>(
  name: string,
  member: MemberOf<Args, string>,
  help: string | readonly string[],
): CLIValueOption<Args> {
  return {
    names: [name],
    value: '<path>',
    expects: 'a path',
    read: (args, raw) => void ((args[member] as string) = raw),
    help,
  };
}
