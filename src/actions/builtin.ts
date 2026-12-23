import type { KnowledgeIndex } from '../knowledge/KnowledgeIndex.js';
import type { FoundFiles } from '../vault/FoundFiles.js';
import { describeRedactions, readRedacted } from '../core/readRedacted.js';
import { VictorError } from '../core/VictorError.js';
import type { MemoryManager } from '../memory/MemoryManager.js';
import type { NotepadManager } from '../notepad/NotepadManager.js';
import type { ImageSearch } from '../images/ImageSearch.js';
import type { ImageResultsStore } from '../images/ImageResultsStore.js';
import type { DocsProvider } from '../integrations/google/DocsProvider.js';
import type { GmailProvider } from '../integrations/google/GmailProvider.js';
import type { CalendarProvider } from '../integrations/google/CalendarProvider.js';
import type { SettingsManager } from '../settings/SettingsManager.js';
import {
  SETTINGS_KEYS,
  SETTINGS_SCHEMA,
  type VictorSettings,
  type SettingsKey,
} from '../settings/schema.js';
import type { ActionDefinition } from './action.js';
import { docsActions } from './docs.js';
import { googleActions } from './google.js';
import type { OutboundManager } from '../outbound/OutboundManager.js';
import { imageActions } from './images.js';
import { phoneActions } from './phone.js';
import { computerActions, type ComputerActionServices } from './computer.js';
import { optionalNumber, readString, readValue } from './action.js';

/**
 * The actions that exist today.
 *
 * The specification lists twenty things Victor should eventually be able to do
 * to its own application. This file holds the ones that are genuinely wired to
 * a working service, and nothing else. An action that returns a plausible
 * result without doing anything is worse than a missing action: the planner
 * will use it, report success, and the user will believe it.
 *
 * So the list is short on purpose, and grows as each capability is actually
 * built rather than in anticipation of it.
 */

/**
 * Settings Victor will not change on its own.
 *
 * Derived rather than listed, so a new privacy or relay setting is protected
 * the moment it is added and not the moment someone remembers to add it here.
 *
 * The important one is `quickActions`: without this rule, "skip confirmation
 * on destructive actions" would itself be a setting an action could turn on,
 * and every confirmation in Victor would be one action call away from being
 * switched off. A permission that can grant itself is not a permission.
 */
export function isProtectedSetting(key: SettingsKey): boolean {
  const field = SETTINGS_SCHEMA[key];
  if (field.section === 'privacy' || field.section === 'relay') return true;
  // Secrets are not settings, but a field that names one must not be writable
  // by a planner even so.
  return /secret|token|password|credential/i.test(key);
}

export const CHANGEABLE_SETTING_KEYS: readonly string[] = SETTINGS_KEYS.filter(
  (key) => !isProtectedSetting(key),
);

export interface BuiltinActionServices {
  settings: SettingsManager;
  knowledge: KnowledgeIndex;
  memory: MemoryManager;
  /**
   * Absent in tests that do not exercise the Notepad. Where it is absent, the
   * delete action is not registered at all, so a Victor without a notepad
   * refuses to delete a note rather than pretending to have deleted one.
   */
  notepad?: NotepadManager;
  /** Absent in tests that do not exercise image search. */
  images?: { search: ImageSearch; results: ImageResultsStore };
  /**
   * Acting on this computer. Absent in a browser, where there is no shell to
   * act through - and absent means the actions are not registered at all,
   * rather than registered and failing when used.
   */
  computer?: ComputerActionServices;
  /**
   * Where a search writes down what it found, so the galaxy can mark it.
   * Absent in tests that do not exercise the graph; absent means a search
   * still works and simply marks nothing.
   */
  found?: FoundFiles;
  /** Absent in tests that do not exercise Google Docs. */
  docs?: DocsProvider;
  /** Absent in tests that do not exercise mail or calendar. */
  google?: {
    gmail: GmailProvider;
    calendar: CalendarProvider;
    /** The outbox. Without it `mail.draft` is not offered - see googleActions. */
    outbound?: OutboundManager;
  };
}

function changeSetting(settings: SettingsManager): ActionDefinition {
  return {
    id: 'settings.change',
    label: 'Change a setting',
    group: 'settings',
    summary: 'Change one Victor setting. Privacy, permission and relay settings are not included.',
    parameters: {
      key: {
        type: 'string',
        description: 'Which setting to change.',
        required: true,
        options: CHANGEABLE_SETTING_KEYS,
      },
      value: {
        type: 'value',
        description: 'The new value. Out-of-range numbers are clamped to the allowed range.',
        required: true,
      },
    },
    permission: null,
    // Reversible, visible, and confined to settings that cannot weaken a
    // safeguard. Confirming each one would train the user to click through.
    confirmation: 'none',
    reversible: true,
    appliesTo: ['setting'],
    describe: (params) => {
      const key = readString(params, 'key') as SettingsKey;
      return `Set "${SETTINGS_SCHEMA[key].label}" to ${String(readValue(params, 'value'))}.`;
    },
    run: async (params) => {
      const key = readString(params, 'key') as SettingsKey;
      if (isProtectedSetting(key)) {
        // Unreachable through `run`, because the parameter options exclude
        // these. Kept so the rule survives someone widening the options.
        throw new VictorError('PERMISSION_DENIED', 'That setting can only be changed by you.', {
          remedy: 'settings:privacy',
          technical: `Refused a protected setting: ${key}`,
        });
      }

      // SettingsManager validates and coerces; the cast is the boundary
      // between a runtime key and the compile-time settings type.
      const applied = await settings.set(key, readValue(params, 'value') as VictorSettings[typeof key]);
      return {
        message: `"${SETTINGS_SCHEMA[key].label}" is now ${String(applied)}.`,
        data: { key, value: applied },
      };
    },
  };
}

function searchFiles(knowledge: KnowledgeIndex, found: FoundFiles | undefined): ActionDefinition {
  return {
    id: 'knowledge.search',
    label: 'Search files',
    group: 'knowledge',
    summary: 'Keyword search across the documents Victor has indexed.',
    parameters: {
      query: {
        type: 'string',
        description: 'What to look for.',
        required: true,
        maxLength: 200,
      },
      limit: {
        type: 'number',
        description: 'How many passages to return.',
        required: false,
        min: 1,
        max: 50,
      },
      projectId: {
        type: 'string',
        description: 'Restrict the search to one project.',
        required: false,
        maxLength: 100,
      },
    },
    permission: 'FILES_READ',
    confirmation: 'none',
    reversible: true,
    appliesTo: ['file', 'project'],
    describe: (params) => `Search your indexed files for "${readString(params, 'query')}".`,
    run: async (params) => {
      const query = readString(params, 'query');
      const limit = optionalNumber(params, 'limit');
      const projectId = params['projectId'];

      const hits = await knowledge.search(query, {
        ...(limit !== undefined ? { limit } : {}),
        ...(typeof projectId === 'string' ? { projectId } : {}),
      });

      /*
        Written down so the Graph screen can light up what was found.
        Recorded even when nothing matched: leaving the previous search
        lit would answer a question that was not asked.
      */
      found?.record(query, hits.map((hit) => hit.fileName));

      /*
        Credentials in the matched passages are replaced by a note
        saying whether they are filled in, before the passages go
        anywhere near the model. Victor can still say "your API key is
        set" or "you have not set it"; he cannot say what it is.

        This narrows the exposure, it does not close it: the detector
        is a list of shapes, and an unlabelled password in prose looks
        like a word. Not indexing folders full of credentials is still
        the protection that actually holds.
      */
      const safeHits = hits.map((hit) => {
        const { text, redactions } = readRedacted(hit.snippet);
        return redactions.length === 0 ? hit : { ...hit, snippet: text };
      });
      const hidden = describeRedactions(
        hits.flatMap((hit) => readRedacted(hit.snippet).redactions),
      );

      return {
        // Says what was searched, so an empty result is not read as "you have
        // no files" when it means "nothing indexed matched".
        message:
          hits.length === 0
            ? `Nothing in your indexed files matches "${query}".`
            : `${hits.length} passage${hits.length === 1 ? '' : 's'} in your indexed files match "${query}".${
                hidden === null ? '' : ` ${hidden}`
              }`,
        data: safeHits,
      };
    },
  };
}

function forgetMemory(memory: MemoryManager): ActionDefinition {
  const preview = (content: string): string =>
    content.length <= 80 ? content : `${content.slice(0, 77)}...`;

  return {
    id: 'memory.forget',
    label: 'Forget',
    group: 'memory',
    summary: 'Delete one thing Victor remembers about you.',
    parameters: {
      id: {
        type: 'string',
        description: 'Which memory to delete.',
        required: true,
        maxLength: 100,
      },
    },
    permission: null,
    confirmation: 'destructive',
    // Nothing restores it. The confirmation says so.
    reversible: false,
    appliesTo: ['memory'],
    describe: async (params) => {
      const id = readString(params, 'id');
      const record = await memory.get(id);
      // The confirmation shows the memory itself. An id is not something a
      // person can judge, and a confirmation nobody can judge is a formality.
      return record ? `Forget: "${preview(record.content)}"` : 'Forget a memory that no longer exists.';
    },
    run: async (params) => {
      const id = readString(params, 'id');
      const record = await memory.get(id);
      if (!record) {
        throw new VictorError('NOT_FOUND', 'Victor has no memory like that to forget.', {
          technical: `No memory record with id ${id}`,
        });
      }

      await memory.delete(id);
      return { message: `Forgotten: "${preview(record.content)}"` };
    },
  };
}

/**
 * Deleting a note.
 *
 * It goes through the action pipeline rather than straight to the store for
 * one reason: that is what puts a confirmation in front of it, and the
 * confirmation shows the note's title rather than its id. An id is not
 * something a person can judge, and a confirmation nobody can judge is a
 * formality. Nothing restores a deleted note, and the confirmation says so.
 */
/**
 * Writing a note, title first.
 *
 * You asked for this shape specifically: "If I tell it to write something
 * in a notepad, it will ask me first what to put in as a caption. And then
 * as the note."
 *
 * Both parameters are required, and the summary says in words to ask for
 * them one at a time rather than inventing them. That is deliberate: a
 * model handed an optional title will cheerfully write its own, and a note
 * filed under a heading you did not choose is harder to find later than no
 * note at all. Required means it has to come back and ask.
 *
 * No confirmation. A note can be deleted, and asking "shall I save this?"
 * directly after you dictated it is asking whether you meant the thing you
 * just said.
 */
function writeNote(notepad: NotepadManager): ActionDefinition {
  return {
    id: 'notepad.write',
    label: 'Write a note',
    group: 'notepad',
    summary:
      'Save a new note in the Notepad. Ask the person what the title should be ' +
      'first, then what the note should say, and use their words. Do not invent ' +
      'either one.',
    parameters: {
      title: {
        type: 'string',
        description: 'The heading for the note, in the person\'s own words. Ask for it first.',
        required: true,
        maxLength: 200,
      },
      content: {
        type: 'string',
        description: 'What the note says. Ask for it after the title.',
        required: true,
        maxLength: 20000,
      },
    },
    permission: null,
    confirmation: 'none',
    reversible: true,
    appliesTo: ['none', 'note'],
    describe: (params) => `Write a note titled "${readString(params, 'title')}".`,
    run: async (params) => {
      const title = readString(params, 'title').trim();
      const content = readString(params, 'content').trim();

      // Refused rather than saved empty. A note with no body is a title
      // sitting in a list, and it reads as Victor having lost the contents.
      if (content === '') {
        throw new VictorError('VALIDATION_FAILED', 'There is nothing to put in the note yet.', {
          technical: 'notepad.write called with empty content',
        });
      }
      if (title === '') {
        throw new VictorError('VALIDATION_FAILED', 'The note needs a title.', {
          technical: 'notepad.write called with empty title',
        });
      }

      const note = await notepad.save({ content, title });
      return { message: `Saved: "${note.title}"`, data: { id: note.id } };
    },
  };
}

function deleteNote(notepad: NotepadManager): ActionDefinition {
  return {
    id: 'notepad.delete',
    label: 'Delete a note',
    group: 'notepad',
    summary: 'Delete one note from the Notepad.',
    parameters: {
      id: {
        type: 'string',
        description: 'Which note to delete.',
        required: true,
        maxLength: 100,
      },
    },
    permission: null,
    confirmation: 'destructive',
    // There is no bin and no archive. The confirmation is the only chance.
    reversible: false,
    appliesTo: ['note'],
    describe: async (params) => {
      const note = await notepad.get(readString(params, 'id'));
      return note ? `Delete the note "${note.title}"` : 'Delete a note that no longer exists.';
    },
    run: async (params) => {
      const id = readString(params, 'id');
      const note = await notepad.get(id);
      if (!note) {
        throw new VictorError('NOT_FOUND', 'There is no note like that to delete.', {
          technical: `No note with id ${id}`,
        });
      }

      await notepad.remove(id);
      return { message: `Deleted: "${note.title}"` };
    },
  };
}

export function builtinActions(services: BuiltinActionServices): ActionDefinition[] {
  return [
    changeSetting(services.settings),
    searchFiles(services.knowledge, services.found),
    forgetMemory(services.memory),
    ...(services.notepad ? [writeNote(services.notepad), deleteNote(services.notepad)] : []),
    ...phoneActions({ settings: services.settings }),
    // Only where there is a computer to act on. In a browser these are absent
    // rather than present and failing, so "what can you do" does not list
    // three things that cannot happen.
    ...(services.computer ? computerActions(services.computer) : []),
    ...(services.images
      ? imageActions({
          search: services.images.search,
          results: services.images.results,
          settings: services.settings,
        })
      : []),
    ...(services.docs ? docsActions({ docs: services.docs }) : []),
    ...(services.google ? googleActions(services.google) : []),
  ];
}
