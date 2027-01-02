/**
 * Workspace registry (spec 3, and the reference interface's left navigation).
 *
 * Workspaces are declared as data so the sidebar, the router and the
 * orchestrator's navigation tool all read one list rather than each keeping
 * their own copy. Adding a workspace is a single entry here.
 *
 * `phase` records the milestone that makes a workspace functional, and
 * `implemented` is the honest flag the UI keys off: a workspace that cannot do
 * its job yet says so rather than presenting controls that do nothing.
 */

export const WORKSPACE_IDS = [
  'home',
  'conversations',
  'memory',
  'notepad',
  'files',
  'photos',
  'inbox',
  'outbox',
  'portable',
  'web-research',
  'coding',
  'image-generation',
  'image-search',
  'earth',
  'storage',
  'upload-project',
  'gesture-control',
  'spatial',
  'graph',
  'molecular',
  'solid',
  'models',
  'settings',
  'system',
  'status',
] as const;

export type WorkspaceId = (typeof WORKSPACE_IDS)[number];

/**
 * Which part of the sidebar a workspace belongs in.
 *
 * Eighteen entries in one flat list is a wall rather than a menu: everything
 * has equal weight, so nothing has any, and finding the one you want means
 * reading all of them. Grouping keeps every choice and makes the list
 * scannable - you read four headings instead of eighteen labels.
 */
export type WorkspaceGroup = 'talk' | 'mail' | 'make' | 'know' | 'machine';

export const GROUP_LABELS: Readonly<Record<WorkspaceGroup, string>> = {
  talk: 'Talk',
  mail: 'Mail & time',
  make: 'Make',
  know: 'Know',
  machine: 'This machine',
};

/** The order the groups appear in, most-used first. */
export const GROUP_ORDER: readonly WorkspaceGroup[] = ['talk', 'mail', 'make', 'know', 'machine'];

export interface WorkspaceDescriptor {
  /** Where it sits in the sidebar. Absent means it is not in the sidebar. */
  group?: WorkspaceGroup;
  id: WorkspaceId;
  title: string;
  subtitle: string;
  /** Spoken or typed aliases that should resolve to this workspace. */
  aliases: readonly string[];
  phase: number;
  implemented: boolean;
  /** False for entries reachable only indirectly (e.g. the status panel). */
  inSidebar: boolean;
}

export const WORKSPACES: Readonly<Record<WorkspaceId, WorkspaceDescriptor>> = {
  status: {
    id: 'status',
    group: 'machine',
    title: 'Status',
    subtitle: 'Every code Victor has raised, and what is still live.',
    aliases: ['codes', 'alerts', 'health', 'incidents', 'system health'],
    phase: 3,
    implemented: true,
    inSidebar: true,
  },
  home: {
    id: 'home',
    title: 'Victor',
    subtitle: 'Ask anything by voice or text.',
    aliases: ['chat', 'assistant', 'main', 'console', 'talk', 'new conversation'],
    phase: 3,
    implemented: true,
    inSidebar: false,
  },
  conversations: {
    id: 'conversations',
    group: 'talk',
    title: 'Conversations',
    subtitle: 'Your saved conversations.',
    aliases: ['history', 'chats', 'transcripts'],
    phase: 3,
    implemented: true,
    inSidebar: true,
  },
  memory: {
    id: 'memory',
    group: 'talk',
    title: 'Memory',
    subtitle: 'What Victor remembers, and what it forgets.',
    aliases: ['memories', 'remember', 'recall'],
    phase: 4,
    implemented: true,
    inSidebar: true,
  },
  notepad: {
    id: 'notepad',
    group: 'talk',
    title: 'Notepad',
    subtitle: "Notes you asked Victor to keep. Nothing is written here unless you ask.",
    aliases: ['notes', 'note', 'notebook', 'note pad', 'scratchpad'],
    phase: 4,
    implemented: true,
    inSidebar: true,
  },
  files: {
    id: 'files',
    group: 'know',
    title: 'Files',
    subtitle: 'Files you imported, and what Victor can search inside them.',
    aliases: ['documents', 'knowledge', 'library'],
    phase: 4,
    implemented: true,
    inSidebar: true,
  },
  'web-research': {
    id: 'web-research',
    group: 'know',
    title: 'Web Research',
    subtitle: 'Search the web, with every claim beside its source.',
    aliases: ['web', 'search', 'research', 'browse', 'internet'],
    phase: 6,
    implemented: true,
    inSidebar: true,
  },
  coding: {
    id: 'coding',
    group: 'make',
    title: 'Coding',
    subtitle: 'Write code, locally. Nothing is run.',
    aliases: ['code', 'programming', 'develop', 'write code'],
    phase: 6,
    implemented: true,
    inSidebar: true,
  },
  inbox: {
    id: 'inbox',
    group: 'mail',
    title: 'Inbox',
    subtitle: 'Your unread mail, and the few things Victor may do with it.',
    aliases: ['mail', 'email', 'inbox', 'my mail', 'my email', 'gmail'],
    phase: 6,
    implemented: true,
    inSidebar: true,
  },
  outbox: {
    id: 'outbox',
    group: 'mail',
    title: 'Outbox',
    subtitle: 'Messages waiting for you to read them and agree.',
    aliases: ['outbox', 'drafts', 'sending', 'sent', 'messages waiting'],
    phase: 6,
    implemented: true,
    inSidebar: true,
  },
  portable: {
    id: 'portable',
    group: 'machine',
    title: 'Take It With You',
    subtitle: 'Put Victor on a flash drive, choosing exactly what goes.',
    aliases: ['portable', 'flash drive', 'usb', 'usb stick', 'take it with me', 'memory stick'],
    phase: 6,
    implemented: true,
    inSidebar: true,
  },
  'image-search': {
    id: 'image-search',
    group: 'make',
    title: 'Image Search',
    subtitle: 'Find pictures on the web, with their source and licence.',
    aliases: ['images', 'image search', 'pictures', 'find images', 'photos'],
    phase: 6,
    implemented: true,
    inSidebar: true,
  },
  photos: {
    id: 'photos',
    group: 'know',
    title: 'Photos',
    subtitle: 'Your pictures, when each was taken, and what is in it.',
    aliases: ['photos', 'photo', 'pictures', 'my pictures', 'my photos', 'gallery', 'album', 'photo album', 'photo library'],
    phase: 3,
    implemented: true,
    inSidebar: true,
  },
  'image-generation': {
    id: 'image-generation',
    group: 'make',
    title: 'Make Pictures',
    subtitle: 'Draw, paint and change pictures.',
    aliases: ['image generation', 'make pictures', 'generate image', 'art', 'picture maker', 'drawing', 'painting', 'image editor'],
    phase: 8,
    implemented: true,
    inSidebar: true,
  },
  earth: {
    id: 'earth',
    group: 'know',
    title: 'Victor Earth',
    subtitle: 'The globe as it is now, maps down to the street, weather and earthquakes.',
    aliases: ['map', 'maps', 'globe', 'geography', 'earth', 'location', 'world', 'world map'],
    phase: 10,
    implemented: true,
    inSidebar: true,
  },
  storage: {
    id: 'storage',
    group: 'machine',
    title: 'Storage',
    subtitle: 'Space used by Victor and its data.',
    aliases: ['disk', 'space', 'usage', 'capacity'],
    phase: 11,
    implemented: true,
    inSidebar: true,
  },
  'upload-project': {
    id: 'upload-project',
    group: 'know',
    title: 'Upload Project',
    subtitle: 'Import files and create a project.',
    aliases: ['import', 'upload', 'new project', 'projects', 'project'],
    phase: 3,
    implemented: true,
    inSidebar: true,
  },
  'gesture-control': {
    id: 'gesture-control',
    group: 'machine',
    title: 'Gesture Control',
    subtitle: 'Camera, vision and hand tracking.',
    aliases: ['camera', 'camera mode', 'gestures', 'hands', 'vision', 'webcam'],
    phase: 7,
    implemented: true,
    inSidebar: true,
  },
  spatial: {
    id: 'spatial',
    group: 'make',
    title: 'Spatial',
    subtitle: 'Manipulate objects by hand over the camera view.',
    aliases: ['spatial mode', 'objects', 'stage', 'hand control', 'manipulate'],
    phase: 7,
    implemented: true,
    inSidebar: true,
  },
  graph: {
    id: 'graph',
    group: 'know',
    title: 'Graph',
    // Not "your notes". These are markdown files in a vault folder on your
    // disk, which Victor reads and never wrote. A note in Victor is a Notepad
    // note, and the two must not share a word - the user cannot see which
    // one they have got.
    subtitle: 'Your files, your Chrome and Google, all in one place.',
    aliases: ['galaxy', 'my galaxy', 'vault', 'vault graph', 'links', 'map of my vault', 'knowledge graph'],
    phase: 4,
    implemented: true,
    inSidebar: true,
  },
  solid: {
    id: 'solid',
    group: 'make',
    title: 'Victor 3D',
    subtitle: 'Open, measure and make things in 3D.',
    aliases: ['3d', 'victor 3d', '3d viewer', '3d model', '3d models', '3d printing', 'models in 3d'],
    phase: 9,
    implemented: true,
    inSidebar: true,
  },
  molecular: {
    id: 'molecular',
    group: 'know',
    title: 'Molecular',
    subtitle: 'Molecules, crystals and elements in 3D.',
    aliases: ['victor molecular', 'chemistry', 'chemistry lab', 'molecules', 'molecule viewer', 'periodic table', 'elements'],
    phase: 7,
    implemented: true,
    inSidebar: true,
  },
  models: {
    id: 'models',
    group: 'machine',
    title: 'Local AI',
    subtitle: 'Models on this machine, and what will fit.',
    aliases: ['models', 'local ai', 'local model', 'ollama', 'brain', 'llm'],
    phase: 6,
    implemented: true,
    inSidebar: true,
  },
  settings: {
    id: 'settings',
    group: 'machine',
    title: 'Settings',
    subtitle: 'Providers, privacy, storage and appearance.',
    aliases: ['preferences', 'options', 'config', 'configure'],
    phase: 2,
    implemented: true,
    inSidebar: true,
  },
  system: {
    id: 'system',
    title: 'System',
    subtitle: 'Host capabilities, hardware and activity log.',
    aliases: ['status', 'diagnostics', 'about', 'logs', 'health'],
    phase: 2,
    implemented: true,
    // Reached from the status panel rather than the sidebar, matching the
    // reference interface, which has no System entry in its navigation.
    inSidebar: false,
  },
};

export const WORKSPACE_LIST: readonly WorkspaceDescriptor[] = WORKSPACE_IDS.map(
  (id) => WORKSPACES[id],
);

export const SIDEBAR_WORKSPACES: readonly WorkspaceDescriptor[] = WORKSPACE_LIST.filter(
  (workspace) => workspace.inSidebar,
);

export function isWorkspaceId(value: string): value is WorkspaceId {
  return (WORKSPACE_IDS as readonly string[]).includes(value);
}

/**
 * Resolve free text to a workspace.
 *
 * Deliberately literal alias matching, not intent detection. Real intent
 * routing belongs to a language provider in a later phase; presenting this as
 * more than lookup would misrepresent what it does.
 */
export function resolveWorkspace(input: string): WorkspaceId | null {
  const normalized = input.trim().toLowerCase();
  if (normalized === '') return null;
  if (isWorkspaceId(normalized)) return normalized;

  for (const descriptor of WORKSPACE_LIST) {
    if (descriptor.title.toLowerCase() === normalized) return descriptor.id;
    if (descriptor.aliases.includes(normalized)) return descriptor.id;
  }

  // Fall back to a contained alias, e.g. "open camera mode please". Longest
  // candidates are tried first so "new conversation" beats "conversation".
  const candidates: Array<{ id: WorkspaceId; text: string }> = [];
  for (const descriptor of WORKSPACE_LIST) {
    candidates.push({ id: descriptor.id, text: descriptor.id });
    candidates.push({ id: descriptor.id, text: descriptor.title.toLowerCase() });
    for (const alias of descriptor.aliases) candidates.push({ id: descriptor.id, text: alias });
  }
  candidates.sort((a, b) => b.text.length - a.text.length);

  for (const candidate of candidates) {
    if (normalized.includes(candidate.text)) return candidate.id;
  }

  return null;
}
