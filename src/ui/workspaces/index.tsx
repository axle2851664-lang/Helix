import { useVictor } from '../VictorProvider.js';
import { PendingWorkspace } from './PendingWorkspace.js';
import { SettingsWorkspace } from './SettingsWorkspace.js';
import { SystemWorkspace } from './SystemWorkspace.js';
import { ConversationsWorkspace } from './ConversationsWorkspace.js';
import { HomeWorkspace } from '../chat/HomeWorkspace.js';
import { ProjectsWorkspace } from '../projects/ProjectsWorkspace.js';
import { CodingWorkspace } from '../coding/CodingWorkspace.js';
import { InboxWorkspace } from '../mail/InboxWorkspace.js';
import { OutboxWorkspace } from '../outbound/OutboxWorkspace.js';
import { PortableWorkspace } from '../portable/PortableWorkspace.js';
import { ImageSearchWorkspace } from '../images/ImageSearchWorkspace.js';
import type { VictorResponse } from '../../core/VictorOrchestrator.js';
import { MemoryWorkspace } from '../memory/MemoryWorkspace.js';
import { NotepadWorkspace } from '../notepad/NotepadWorkspace.js';
import { FilesWorkspace } from '../knowledge/FilesWorkspace.js';
import { StorageWorkspace } from '../storage/StorageWorkspace.js';
import { EarthWorkspace } from '../earth/EarthWorkspace.js';
import { ModelsWorkspace } from '../ai/ModelsWorkspace.js';
import { CameraWorkspace } from '../camera/CameraWorkspace.js';
import { SpatialWorkspace } from '../spatial/SpatialWorkspace.js';
import { GraphWorkspace } from '../graph/GraphWorkspace.js';
import { WORKSPACES, type WorkspaceId } from './registry.js';

/**
 * Workspace router. Each id maps to exactly one component; workspaces whose
 * subsystem is not built render PendingWorkspace with their real dependency
 * status rather than a placeholder screen.
 */
export function WorkspaceView({
  workspace,
  conversationId,
  ensureConversation,
  selectedProjectId,
  onSelectProject,
  onOpenProject,
  onNavigate,
  onOpenConversation,
  onOpenNote,
  onUi,
  openNoteId,
}: {
  workspace: WorkspaceId;
  conversationId: string | null;
  ensureConversation: () => Promise<string>;
  selectedProjectId: string | null;
  onSelectProject: (projectId: string | null) => void;
  onOpenProject: (projectId: string) => void;
  onNavigate: (workspace: WorkspaceId) => void;
  onOpenConversation: (conversationId: string) => void;
  /** Called when a tool resolved a note the Notepad should open on. */
  onOpenNote: (noteId: string) => void;
  /** Called when Victor asked for a change to the interface itself. */
  onUi: (ui: VictorResponse['ui']) => void;
  /** Set when a tool resolved a note the Notepad should open on. */
  openNoteId: string | null;
}) {
  switch (workspace) {
    case 'home':
      return (
        <HomeWorkspace
          conversationId={conversationId}
          ensureConversation={ensureConversation}
          onNavigate={onNavigate}
          onOpenProject={onOpenProject}
          onOpenNote={onOpenNote}
          onUi={onUi}
        />
      );
    case 'conversations':
      return <ConversationsWorkspace onOpen={onOpenConversation} />;
    case 'settings':
      return <SettingsWorkspace />;
    case 'system':
      return <SystemWorkspace />;
    case 'memory':
      return <MemoryWorkspace />;
    case 'notepad':
      return <NotepadWorkspace openNoteId={openNoteId} onClose={() => onNavigate('home')} />;
    case 'files':
      return <FilesWorkspace />;
    case 'web-research':
      return <WebResearchPending />;
    case 'coding':
      return <CodingWorkspace />;
    case 'inbox':
      return <InboxWorkspace />;
    case 'outbox':
      return <OutboxWorkspace />;
    case 'portable':
      return <PortableWorkspace />;
    case 'image-search':
      return <ImageSearchWorkspace />;
    case 'image-generation':
      return <ImageGenerationPending />;
    case 'earth':
      return <EarthWorkspace />;
    case 'storage':
      return <StorageWorkspace />;
    case 'upload-project':
      return (
        <ProjectsWorkspace
          selectedProjectId={selectedProjectId}
          onSelectProject={onSelectProject}
        />
      );
    case 'gesture-control':
      return <CameraWorkspace />;
    case 'spatial':
      return <SpatialWorkspace />;
    case 'models':
      return <ModelsWorkspace />;
    case 'graph':
      return <GraphWorkspace />;
    default: {
      const never: never = workspace;
      void never;
      return null;
    }
  }
}

function WebResearchPending() {
  const { platform } = useVictor();
  return (
    <PendingWorkspace
      descriptor={WORKSPACES['web-research']}
      planned={[
        'Search the web and summarise results with citations.',
        'Fetch and read a specific page on request.',
        'Show which sources were used for an answer.',
      ]}
      inPlace={[
        'Connectivity is tracked, and Victor stops retrying cloud requests when offline.',
        `This host currently reports ${platform.isOnline() ? 'online' : 'offline'}.`,
      ]}
      blockedBy="No web search provider is configured, and the app's content security policy currently permits no external origins. Both are set up in phase 6."
    />
  );
}

function ImageGenerationPending() {
  const { platform } = useVictor();
  return (
    <PendingWorkspace
      descriptor={WORKSPACES['image-generation']}
      planned={[
        'Generate images from a prompt.',
        'Save results into a project with their prompt and settings.',
        'Feed a generated image into the 2D-to-3D pipeline.',
      ]}
      inPlace={['Generated assets have a reserved storage location, separate from originals.']}
      requires={[{ label: 'GPU acceleration', status: platform.capabilities.webgl2 }]}
      blockedBy="No image provider is configured. Local image generation is additionally not viable on this machine's integrated GPU, which has no dedicated VRAM - a cloud provider is the realistic route here."
    />
  );
}

