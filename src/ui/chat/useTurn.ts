import { useCallback, useEffect, useRef, useState } from 'react';
import { useVictor } from '../VictorProvider.js';
import { forSpeech, withTopOf } from '../../voice/speech.js';
import type { VictorResponse } from '../../core/VictorOrchestrator.js';
import type { WorkspaceId } from '../workspaces/registry.js';

/**
 * One turn with Victor, wherever it was started from.
 *
 * This used to live inside the home workspace, which was fine while the only
 * way to say something was to type it there. It is not fine now the sphere is
 * a fixture of the whole shell: pressing it on the settings screen has to
 * start the same turn, through the same path, and a second copy of this
 * function living next to the sphere would be two paths that agree until the
 * day they do not.
 *
 * So there is one. The shell owns it and hands it to both the composer and
 * the sphere.
 *
 * `busy` and `streaming` are here rather than in the conversation store on
 * purpose: a half-written reply is not a message, and persisting each token
 * would fill the history with fragments of answers that may never finish.
 * Keeping them here also means a turn started by voice from another screen
 * still shows as in progress when the user comes back to the transcript -
 * which it did not when this lived in the workspace.
 */

export interface TurnOptions {
  conversationId: string | null;
  ensureConversation: () => Promise<string>;
  onNavigate: (workspace: WorkspaceId) => void;
  onOpenProject: (projectId: string) => void;
  onOpenNote: (noteId: string) => void;
  onUi: (ui: VictorResponse['ui']) => void;
}

export interface Speak {
  /** Resolves when he has finished, or been cut off. */
  readonly say: (reply: string) => Promise<void>;
  readonly wanted: () => boolean;
}

export interface Turn {
  /**
   * Submit text. `speak` is a call: the reply is said aloud, if it is still
   * `wanted` by then. It is written down either way.
   */
  send: (text: string, options?: { speak?: Speak; /** One that is shown with it. */ picture?: string }) => Promise<void>;
  busy: boolean;
  /** The reply so far, while it is still arriving. */
  streaming: string;
}

export function useTurn(options: TurnOptions): Turn {
  const { orchestrator, voice, bus } = useVictor();
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState('');

  // Read through a ref so `send` does not change identity on every render,
  // which would restart the call loop that holds it.
  const latest = useRef(options);
  latest.current = options;

  const { conversationId } = options;

  useEffect(() => {
    const stopChunk = bus.on('AI_STREAM_CHUNK', (event) => {
      // Scoped to this conversation. Two open at once must not write into
      // each other, and a chunk shown under the wrong one is worse than no
      // streaming at all.
      if (event.conversationId !== conversationId) return;
      setStreaming((sofar) => sofar + event.text);
    });
    const stopEnd = bus.on('AI_STREAM_END', (event) => {
      if (event.conversationId === conversationId) setStreaming('');
    });
    return () => {
      stopChunk();
      stopEnd();
    };
  }, [bus, conversationId]);

  const send = useCallback(
    async (text: string, sendOptions: { speak?: Speak; picture?: string } = {}) => {
      const current = latest.current;
      setStreaming('');
      setBusy(true);
      try {
        const id = await current.ensureConversation();
        // A call with nothing able to speak is a text reply after all.
        const spoken = sendOptions.speak !== undefined && voice.outputBlocker() === null;
        const response = await orchestrator.submit({ text, conversationId: id, spoken, ...(sendOptions.picture === undefined ? {} : { picture: sendOptions.picture }) });

        // The interface first: showing a panel or a clock sits over whatever
        // workspace is open rather than replacing it, so it is not an
        // alternative to navigating.
        if (response.ui) current.onUi(response.ui);

        // A resolved target takes precedence over a plain workspace change:
        // the tool found the specific thing, and landing on the list instead
        // would make the user search for what Victor has already located.
        if (response.openProjectId) current.onOpenProject(response.openProjectId);
        else if (response.openNoteId) current.onOpenNote(response.openNoteId);
        else if (response.navigateTo) current.onNavigate(response.navigateTo);

        // Hung up before it was ready. It is written down, and saying it now
        // would be talking to a room.
        const { speak } = sendOptions;
        if (spoken && speak !== undefined && speak.wanted()) {
          await speak.say(forSpeech(withTopOf(response.text, response.card)));
        }
      } finally {
        setStreaming('');
        setBusy(false);
      }
    },
    [orchestrator, voice],
  );

  return { send, busy, streaming };
}
