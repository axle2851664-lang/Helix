import { packDrive } from './pack.js';

/**
 * The command-line face of `packDrive`.
 *
 * Separate from the logic so the logic can be tested without a process, and
 * so the only untested part of this is argument parsing — which `parseArgs`
 * below is a pure function precisely so that it is not.
 */

export interface ParsedArgs {
  readonly destination: string | null;
  readonly driveLabel: string | null;
  readonly appVersion: string;
  readonly baseUrl: string | undefined;
  readonly help: boolean;
  readonly error: string | null;
}

export const USAGE = `
Put the models on a drive.

  npm run pack:drive -- --to /Volumes/AXUM [--label AXUM]

  --to <path>       where the drive is mounted. Required.
  --label <name>    what the drive calls itself. Optional.
  --version <x.y.z> the application version to record. Defaults to 0.1.0.
  --base-url <url>  where to fetch from. Defaults to the usual host.

It can be run again safely: finished files are skipped and an interrupted
one carries on from where it stopped.
`.trim();

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const base: ParsedArgs = {
    destination: null,
    driveLabel: null,
    appVersion: '0.1.0',
    baseUrl: undefined,
    help: false,
    error: null,
  };

  const out: {
    -readonly [K in keyof ParsedArgs]: ParsedArgs[K];
  } = { ...base };

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    // Every flag here takes a value, so a missing one is an error rather
    // than a silent `undefined` that ends up as a path.
    const value = argv[index + 1];
    const needsValue = (): string | null => {
      if (value === undefined || value.startsWith('--')) {
        out.error = `${flag} needs a value`;
        return null;
      }
      index += 1;
      return value;
    };

    switch (flag) {
      case '--help':
      case '-h':
        out.help = true;
        break;
      case '--to':
        out.destination = needsValue();
        break;
      case '--label':
        out.driveLabel = needsValue();
        break;
      case '--version':
        out.appVersion = needsValue() ?? out.appVersion;
        break;
      case '--base-url':
        out.baseUrl = needsValue() ?? undefined;
        break;
      default:
        out.error = `I do not know the option ${flag}`;
    }
    if (out.error !== null) break;
  }

  if (out.error === null && !out.help && out.destination === null) {
    out.error = 'Say where the drive is with --to';
  }
  return out;
}

export async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv);

  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (args.error !== null) {
    console.error(`${args.error}\n\n${USAGE}`);
    return 1;
  }

  try {
    const result = await packDrive({
      destination: args.destination as string,
      appVersion: args.appVersion,
      // Omitted rather than passed as null, so a run that does not say
      // keeps whatever label the drive already carries.
      ...(args.driveLabel === null ? {} : { driveLabel: args.driveLabel }),
      ...(args.baseUrl === undefined ? {} : { baseUrl: args.baseUrl }),
      log: (line) => console.log(line),
    });
    console.log(
      `\n${result.models.length} model${result.models.length === 1 ? '' : 's'} on the drive, ` +
        `${(result.totalBytes / 1024 ** 3).toFixed(2)} GB.`,
    );
    return 0;
  } catch (cause) {
    // The message is the useful part: it names the file, how far it got and
    // that running again resumes. A stack trace on top of that helps nobody
    // holding a USB stick.
    console.error(`\n${cause instanceof Error ? cause.message : String(cause)}`);
    return 1;
  }
}
