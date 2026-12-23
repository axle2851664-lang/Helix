import { VictorError } from '../core/VictorError.js';
import type { ActionDefinition } from './action.js';
import { readString } from './action.js';
import type { BackgroundWork, Job, WorkOutcome } from '../agent/BackgroundWork.js';

/**
 * Starting work that does not show itself, and asking about it later.
 *
 * Your words: "if i tell it to code something, it can do it in the
 * background without showing me, unless i ask it to."
 *
 * So there is no action here that pushes a result anywhere. `start`
 * returns a job id and nothing else; `list` and `show` are how a result
 * is ever seen, and both are things you ask for. A job finishing is
 * silent by construction rather than by politeness - there is no code
 * path from a finished job to your screen.
 */
export interface BackgroundActionServices {
  work: BackgroundWork;
  /**
   * Runs one instruction to completion, away from the conversation.
   * Supplied by the kernel, which owns the agent; absent in tests.
   */
  perform: (instruction: string, signal: AbortSignal) => Promise<WorkOutcome>;
}

function describeJob(job: Job): string {
  const age = job.finishedAt === null ? 'still going' : 'finished';
  switch (job.state) {
    case 'running':
      return `${job.id}: ${job.title} - ${age}.`;
    case 'done':
      return `${job.id}: ${job.title} - done. ${job.outcome ?? ''}`.trim();
    case 'needs-you':
      return `${job.id}: ${job.title} - waiting for you. ${job.reason ?? ''}`.trim();
    default:
      return `${job.id}: ${job.title} - ${job.state}. ${job.reason ?? ''}`.trim();
  }
}

export function backgroundActions(services: BackgroundActionServices): ActionDefinition[] {
  const { work, perform } = services;

  return [
    {
      id: 'work.start',
      label: 'Work on this in the background',
      group: 'work',
      summary:
        'Begin a task in the background and return immediately. Use this when the person asks for something slow - writing code, working through a lot of files - and does not want to watch it happen. Returns a job id. The result is NOT shown automatically; the person must ask for it.',
      parameters: {
        title: {
          type: 'string',
          required: true,
          description: 'A short name for the task, in the person\u2019s own terms.',
        },
        instruction: {
          type: 'string',
          required: true,
          description: 'The full task to carry out, written so it stands alone.',
        },
      },
      permission: null,
      confirmation: 'none',
      reversible: true,
      appliesTo: ['none', 'panel'],
      describe: (params) => `Start "${readString(params, 'title')}" in the background.`,
      // async so that a validation failure is a rejection rather than a
      // synchronous throw: a run that does both is a trap for callers.
      run: async (params) => {
        const title = readString(params, 'title').trim();
        const instruction = readString(params, 'instruction').trim();
        if (instruction === '') {
          throw new VictorError('VALIDATION_FAILED', 'There is no task to work on yet.');
        }

        const job = work.start({
          title: title === '' ? instruction.slice(0, 60) : title,
          run: (signal) => perform(instruction, signal),
        });

        return {
          message: `Working on it in the background (${job.id}). Ask me when you want to see it.`,
          data: { id: job.id },
        };
      },
    },

    {
      id: 'work.list',
      label: 'What is running in the background',
      group: 'work',
      summary:
        'List background jobs and their state. Use this when the person asks what you are working on, or whether something finished.',
      parameters: {},
      permission: null,
      confirmation: 'none',
      reversible: true,
      appliesTo: ['none', 'panel'],
      describe: () => 'List background work.',
      run: () => {
        const jobs = work.list();
        if (jobs.length === 0) {
          return Promise.resolve({ message: 'Nothing is running in the background.', data: [] });
        }

        /*
          Listing counts as being told. Anything the person has now seen
          stops being unseen, so the indicator does not keep nagging
          about work they just read.
        */
        work.markSeen(jobs.map((job) => job.id));

        return Promise.resolve({
          message: jobs.map(describeJob).join('\n'),
          data: jobs,
        });
      },
    },

    {
      id: 'work.show',
      label: 'Show a background result',
      group: 'work',
      summary: 'Show the full result of one background job, by its id.',
      parameters: {
        id: { type: 'string', required: true, description: 'The job id, such as job-1.' },
      },
      permission: null,
      confirmation: 'none',
      reversible: true,
      appliesTo: ['none', 'panel'],
      describe: (params) => `Show ${readString(params, 'id')}.`,
      run: async (params) => {
        const id = readString(params, 'id').trim();
        const job = work.get(id);
        if (!job) {
          throw new VictorError('NOT_FOUND', `There is no background job called ${id}.`);
        }

        work.markSeen([job.id]);

        if (job.state === 'running') {
          return { message: `${job.title} is still going.`, data: job };
        }

        return {
          message: job.outcome ?? job.reason ?? `${job.title} ended with nothing to show.`,
          data: job,
        };
      },
    },

    {
      id: 'work.stop',
      label: 'Stop background work',
      group: 'work',
      summary: 'Stop a background job that is still running.',
      parameters: {
        id: { type: 'string', required: true, description: 'The job id, such as job-1.' },
      },
      permission: null,
      confirmation: 'none',
      reversible: false,
      appliesTo: ['none', 'panel'],
      describe: (params) => `Stop ${readString(params, 'id')}.`,
      run: async (params) => {
        const id = readString(params, 'id').trim();
        const job = work.get(id);
        if (!job) {
          throw new VictorError('NOT_FOUND', `There is no background job called ${id}.`);
        }
        if (!work.cancel(id)) {
          return {
            message: `${job.title} had already ${job.state === 'done' ? 'finished' : job.state}.`,
            data: job,
          };
        }
        return { message: `Stopped ${job.title}.`, data: work.get(id) };
      },
    },
  ];
}
