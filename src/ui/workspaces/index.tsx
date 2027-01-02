import { lazy, Suspense, type ComponentType } from 'react';
import { WebSearchWorkspace } from '../web/WebSearchWorkspace.js';
import { SettingsWorkspace } from './SettingsWorkspace.js';
import { SystemWorkspace } from './SystemWorkspace.js';
import { ConversationsWorkspace } from './ConversationsWorkspace.js';
import { HomeWorkspace } from '../chat/HomeWorkspace.js';
import { ProjectsWorkspace } from '../projects/ProjectsWorkspace.js';
import { InboxWorkspace } from '../mail/InboxWorkspace.js';
import { OutboxWorkspace } from '../outbound/OutboxWorkspace.js';
import { PortableWorkspace } from '../portable/PortableWorkspace.js';
import { ImageSearchWorkspace } from '../images/ImageSearchWorkspace.js';
import { MemoryWorkspace } from '../memory/MemoryWorkspace.js';
import { NotepadWorkspace } from '../notepad/NotepadWorkspace.js';
import { FilesWorkspace } from '../knowledge/FilesWorkspace.js';
import { StorageWorkspace } from '../storage/StorageWorkspace.js';
import { ModelsWorkspace } from '../ai/ModelsWorkspace.js';
import { CameraWorkspace } from '../camera/CameraWorkspace.js';
import { StatusWorkspace } from './StatusWorkspace.js';
import type { WorkspaceId } from './registry.js';
import type { Turn } from '../chat/useTurn.js';
import type { PanelLayout } from '../../windows/PanelLayout.js';

/**
 * The large screens, fetched when they are opened, or in a quiet moment before that.
 *
 * All of them at once was most of what there was to read before the first window could be
 * drawn, for screens that on most days are not opened.
 */
const later: Array<() => Promise<unknown>> = [];
function screen<P extends object>(fetch: () => Promise<ComponentType<P>>) {
  const load = () => fetch().then((it) => ({ default: it }));
  later.push(load);
  return lazy(load);
}
const EarthWorkspace = screen(() => import('../earth/EarthWorkspace.js').then((it) => it.EarthWorkspace));
const SolidWorkspace = screen(() => import('../solid/SolidWorkspace.js').then((it) => it.SolidWorkspace));
const PaintWorkspace = screen(() => import('../paint/PaintWorkspace.js').then((it) => it.PaintWorkspace));
const PhotosWorkspace = screen(() => import('../photos/PhotosWorkspace.js').then((it) => it.PhotosWorkspace));
const SpatialWorkspace = screen(() => import('../spatial/SpatialWorkspace.js').then((it) => it.SpatialWorkspace));
const GraphWorkspace = screen(() => import('../graph/GraphWorkspace.js').then((it) => it.GraphWorkspace));
const MolecularWorkspace = screen(() => import('../molecular/MolecularWorkspace.js').then((it) => it.MolecularWorkspace));
const CodingWorkspace = screen(() => import('../coding/CodingWorkspace.js').then((it) => it.CodingWorkspace));
/** One after another, so that none of it is felt. Opening one then takes no time at all. */
export async function fetchScreens(): Promise<void> {
  for (const load of later) {
    await load().catch(() => undefined);
    await new Promise((done) => setTimeout(done, 200));
  }
}

/**
 * Workspace router. Each id maps to exactly one component.
 */
export function WorkspaceView(props: Parameters<typeof Screen>[0]) {
  return (
    <Suspense fallback={<p className="hx-muted" role="status" style={{ padding: 24 }}>Opening...</p>}>
      <Screen {...props} />
    </Suspense>
  );
}

function Screen({
  workspace,
  conversationId,
  turn,
  panelLayout,
  selectedProjectId,
  onSelectProject,
  onNavigate,
  onOpenConversation,
  openNoteId,
}: {
  workspace: WorkspaceId;
  conversationId: string | null;
  /** The turn, owned by the shell; see useTurn. */
  turn: Turn;
  /** Where the floating panels are, so gestures can move them. */
  panelLayout: PanelLayout;
  selectedProjectId: string | null;
  onSelectProject: (projectId: string | null) => void;
  onNavigate: (workspace: WorkspaceId) => void;
  onOpenConversation: (conversationId: string) => void;
  /** Set when a tool resolved a note the Notepad should open on. */
  openNoteId: string | null;
}) {
  switch (workspace) {
    case 'home':
      return (
        <HomeWorkspace conversationId={conversationId} turn={turn} />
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
    case 'photos':
      return <PhotosWorkspace />;
    case 'web-research':
      return <WebSearchWorkspace />;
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
      return <PaintWorkspace />;
    case 'earth':
      return <EarthWorkspace />;
    case 'solid':
      return <SolidWorkspace />;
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
      return <SpatialWorkspace panelLayout={panelLayout} turn={turn} />;
    case 'models':
      return <ModelsWorkspace />;
    case 'graph':
      return <GraphWorkspace />;
    case 'molecular':
      return <MolecularWorkspace turn={turn} conversationId={conversationId} />;
    case 'status':
      return <StatusWorkspace />;
    default: {
      const never: never = workspace;
      void never;
      return null;
    }
  }
}

