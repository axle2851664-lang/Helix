/**
 * Victor event catalogue (spec 20).
 *
 * Every cross-module signal is declared here with its payload type. Modules
 * communicate through these events rather than importing each other directly,
 * which is what keeps Camera, Spatial, Memory, Storage and the providers
 * independently removable.
 *
 * Adding an event = add a key here. The EventBus is typed off this map, so a
 * typo in an event name or payload is a compile error, not a silent no-op.
 */

export interface StorageWarningPayload {
  /** Fraction of the effective limit currently used, 0..1 */
  usedFraction: number;
  usedBytes: number;
  limitBytes: number;
  severity: 'high' | 'very-high' | 'critical' | 'exhausted';
}

export interface VictorEventMap {
  // --- Lifecycle ---
  'victor:ready': { startedAt: number };
  'victor:shutdown': { reason: string };

  // --- Projects (spec 7) ---
  PROJECT_CREATED: { projectId: string; name: string };
  PROJECT_OPENED: { projectId: string };
  PROJECT_DELETED: { projectId: string };

  // --- 3D generation (spec 14) ---
  MODEL_GENERATION_STARTED: { jobId: string; sourceFile: string };
  MODEL_GENERATION_COMPLETED: { jobId: string; outputPath: string };
  MODEL_GENERATION_FAILED: { jobId: string; reason: string };

  // --- Spatial mode (spec 12) ---
  SPATIAL_OBJECT_SELECTED: { objectId: string | null };
  SPATIAL_OBJECT_MOVED: { objectId: string; position: [number, number, number] };
  SPATIAL_OBJECT_SCALED: { objectId: string; scale: number };
  SPATIAL_OBJECT_ROTATED: { objectId: string; rotation: [number, number, number] };

  // --- Sensors. These exist so the UI indicator (spec 9/10) can never
  //     fall out of sync with actual device state. ---
  CAMERA_STARTED: { deviceId: string | null };
  CAMERA_STOPPED: { reason: string };
  /** He is speaking with another voice, or his own again. What to say of it. */
  VOICE_SWAPPED: { text: string };
  MICROPHONE_STARTED: { deviceId: string | null };
  MICROPHONE_STOPPED: { reason: string };

  /*
    The voice did not sound right, and the passcode is being asked for.

    An event rather than a direct call because the thing that notices is
    in the audio path and the thing that must react is the gate at the
    root of the interface. Wiring one to the other directly would mean
    the audio code holding a handle on the screen.
  */
  VOICE_CHALLENGED: { reason: string };

  /** The passcode was wrong after a challenge, so Victor is locked. */
  VOICE_LOCKED: { reason: string };

  // --- Memory (spec 6) ---
  MEMORY_SAVED: { memoryId: string; category: string };
  MEMORY_DELETED: { memoryId: string };

  // --- Notepad. Victor's own notes, written only when the user asks. The
  //     events carry the note's id and kind and never a word of its text. ---
  NOTE_SAVED: { noteId: string; category: string };
  NOTE_DELETED: { noteId: string };

  // --- Models (spec 3) ---
  MODEL_INSTALLED: { modelId: string; sizeBytes: number };
  MODEL_REMOVED: { modelId: string };

  // --- Storage (spec 2) ---
  STORAGE_WARNING: StorageWarningPayload;

  /**
   * Free disk space is low, and what Victor did about it.
   *
   * Deliberately not folded into STORAGE_WARNING, which describes how full
   * Victor's own quota is. That is a different measurement with a different
   * fix, and a browser can report the quota while having no idea what the
   * disk is doing.
   */
  DISK_PRESSURE: {
    level: 'low' | 'critical';
    message: string;
    /** Index records removed. Zero on a warning, which clears nothing. */
    cleared: number;
  };

  /**
   * The registry has learned what the local runtime actually has installed.
   *
   * Raised once at startup, after a probe that may fail or take a moment. The
   * status panel needs it because until it lands there is nothing but a
   * placeholder entry to report against - which is how the panel came to read
   * "INFERENCE: Not configured" while a local model was answering.
   */
  AI_MODELS_REGISTERED: { provider: string; usable: number; chosen: string | null };
  /**
   * A key was saved or forgotten in Settings.
   *
   * Carries the variable name, never the value - nothing on the bus should
   * hold a credential, and nothing needs to: the listeners re-ask the shell
   * what it holds rather than being told.
   */
  CREDENTIALS_CHANGED: { name: string };
  /**
   * A piece of a reply as it is generated.
   *
   * Carries the conversation it belongs to, because two conversations can be
   * open and a chunk shown under the wrong one is worse than no streaming at
   * all. `text` is what is new, never the whole reply so far.
   */
  AI_STREAM_CHUNK: { conversationId: string; text: string };
  /** A streamed reply has finished, successfully or not. */
  AI_STREAM_END: { conversationId: string };

  // --- Connectivity (spec 27) ---
  CONNECTIVITY_CHANGED: { mode: 'online' | 'offline' };

  // --- Actions (spec 5). Every action Victor performs is announced, so the
  //     user can see what it did without reading the log. ---
  ACTION_PERFORMED: {
    action: string;
    status: string;
    // Its own type, so that listening for a reason nothing sends cannot compile.
    reason?: import('../actions/ActionRunner.js').RefusalReason;
  };

  // --- Permissions (spec 6). A capability is gated on a decision the user
  //     made, so the UI must be able to see both the asking and the answer. ---
  PERMISSION_REQUESTED: { permission: string; reason: string };
  /**
   * A question is on screen and Victor has stopped until it is answered.
   *
   * Raised by the consent gate, which is the only thing that knows. The core
   * on the home screen has to be able to show "awaiting confirmation" as a
   * state distinct from thinking, and without this it would have to guess -
   * which is exactly the invented telemetry the interface is built to avoid.
   */
  CONSENT_PENDING: { pending: boolean; what: string };

  /**
   * Victor found more than one answer and will not pick between them.
   *
   * Emitted where genuine ambiguity is DETECTED, not guessed at - the
   * only honest source for a "review required" status. Today that is
   * a file request matching several files closely enough that
   * choosing would be a coin flip.
   */
  REVIEW_REQUIRED: { subsystem: string; what: string; options: number };
  PERMISSION_CHANGED: { permission: string; state: string };

  // --- Settings (spec 15) ---
  SETTINGS_CHANGED: { keys: string[] };
  /** Raised when settings can no longer be written to durable storage. */
  SETTINGS_PERSISTENCE_LOST: { reason: string };

  // --- Navigation (spec 3) ---
  WORKSPACE_CHANGED: { workspace: string; previous: string | null };
  /**
   * Somewhere outside the interface asking to go to a screen.
   *
   * The counterpart of WORKSPACE_CHANGED, which reports a move that has
   * already happened. This one requests it, so an action running in the
   * kernel can open a screen without the kernel holding a reference to
   * the interface. The shell is the only thing that may actually move,
   * and it still decides whether to.
   */
  WORKSPACE_REQUESTED: { workspace: string };
  /** What the Photos screen is to be showing: words, as they would be typed there. */
  PHOTOS_WANTED: { words: string };
  /** And for a conversation to be opened, for the same reason. */
  CONVERSATION_REQUESTED: { conversationId: string };

  /**
   * A request to change the interface itself, in the same shape a response's
   * `ui` directive takes.
   *
   * The same channel, deliberately: a palm facing the camera asking for the
   * navigation panel and Victor asking for it in a reply are the same request,
   * and routing one of them around the other is how two ways of showing the
   * sidebar end up disagreeing about whether it is open.
   */
  UI_REQUESTED: {
    sidebar?: 'show' | 'hide';
    /**
     * Victor's own desktop window, not anything inside it.
     *
     * Pressing the dock no longer opens the window - that is the whole
     * point of a sphere on the screen edge - so asking out loud is how it
     * comes up, and this is the channel that carries the asking.
     */
    window?: 'show' | 'hide';
    overlay?: 'time' | null;
    panel?: { name: 'system' | 'weather'; action: 'open' | 'close' };
  };

  // --- Activity. Drives the ACTIVE OPERATION panel, so it must reflect work
  //     that is genuinely happening, never a decorative animation. ---
  ACTIVITY_CHANGED: { kind: string; label: string; detail?: string };

  // --- Knowledge index (spec 12) ---
  KNOWLEDGE_INDEXED: { assetId: string; indexed: boolean };

  // --- Conversations ---
  CONVERSATION_CREATED: { conversationId: string };
  CONVERSATION_OPENED: { conversationId: string };
  CONVERSATION_DELETED: { conversationId: string };
  /** A conversation was given a new name. Carries no title: a listener that
      wants it reads the conversation, and the bus is not a copy of state. */
  CONVERSATION_RENAMED: { conversationId: string };
  MESSAGE_APPENDED: { conversationId: string; role: string };
}

export type VictorEventName = keyof VictorEventMap;
