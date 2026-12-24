import { main } from './pack-cli.js';

/**
 * The entry point, and nothing else.
 *
 * Kept apart from `pack-cli.ts` so that importing the CLI in a test does not
 * run it, and so the exit code is set in exactly one place.
 */
process.exitCode = await main(process.argv.slice(2));
