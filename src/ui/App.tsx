import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { ConsentGate } from './consent/ConsentGate.js';
import { DropZone } from './intake/DropZone.js';
import { VictorMark } from './components/VictorMark.js';
import { Sidebar } from './sidebar/Sidebar.js';
import { TopBar } from './header/TopBar.js';
import { StatusPanel } from './status/StatusPanel.js';
import { LockScreen } from './LockScreen.js';
import { VoiceChallenge } from './voice/VoiceChallenge.js';
import { FloatingPanel } from './panels/FloatingPanel.js';
import { SystemPanel } from './panels/SystemPanel.js';
import { WeatherPanel } from './panels/WeatherPanel.js';

/** The panels Victor can float. */
export type PanelName = 'system' | 'weather';
import { VictorProvider, useVictor, useVictorState, useSettings } from './VictorProvider.js';
import { WorkspaceView, fetchScreens } from './workspaces/index.js';
import { WORKSPACES, isWorkspaceId, type WorkspaceId } from './workspaces/registry.js';
import { useTurn } from './chat/useTurn.js';
import { dockState, hideMainWindow, openMainWindow } from '../platform/dock.js';
import { PanelLayout } from '../windows/PanelLayout.js';
import { CoreDock } from './hero/CoreDock.js';
import { useCall } from './hero/useCall.js';
import { TimeOverlay } from './time/TimeOverlay.js';
import { TimeRail } from './time/TimeRail.js';
import { StopSpeaking } from './voice/StopSpeaking.js';
import type { VictorResponse } from '../core/VictorOrchestrator.js';
import { useAmbientLight } from './glass/useAmbientLight.js';
import { BuildMismatch } from './BuildMismatch.js';
import { StatusAlert } from './status/StatusAlert.js';
import { HandsBanner } from './desktop/HandsBanner.js';
import { ConsentQueue } from './consent/ConsentQueue.js';
import { SideBridge, SideLocked } from './side/SideBridge.js';
import { ScreenPanel } from './desktop/ScreenPanel.js';
import { OwnWindowControls, PlainWindowControls } from './desktop/WindowControls.js';

/**
 * Width at or below which the sidebar becomes an overlay drawer. Mirrors the
 * breakpoint in app.css; keep the two in step.
 */
const SIDEBAR_OVERLAY_WIDTH = 820;

/**
 * Workspaces that own their whole screen.
 *
 * Every other workspace gets a title and a subtitle above it, which is right
 * for a panel of controls and wrong for a surface you are looking at or
 * writing on. The home screen was already exempt; the Notepad is exempt for
 * the same reason - a heading reading "Notepad / Notes you asked Victor to
 * keep" above a page you are typing on is furniture between you and the page.
 */
const FULL_BLEED: ReadonlySet<WorkspaceId> = new Set<WorkspaceId>(['home', 'notepad', 'spatial', 'graph', 'molecular', 'earth', 'solid']);

/**
 * The Victor application shell: three columns - navigation, workspace, status.
 *
 * Kept thin on purpose. It owns layout, navigation and the current
 * conversation, and delegates everything else to workspace components and the
 * kernel's managers (spec 19).
 */
export function App() {
  return (
    <>
      {/*
        Outside the provider on purpose: a build mismatch can stop the
        kernel starting, and this is the one message that explains why.
      */}
      <BuildMismatch />
      <VictorProvider>
        <VictorShell />
      </VictorProvider>
    </>
  );
}

function VictorShell() {
  const { state } = useVictorState();

  if (state.phase === 'starting') {
    return (
      <div className="hx-boot">
        <PlainWindowControls />
        <VictorMark status="PROCESSING" size={84} />
        <p className="hx-boot__label">Starting</p>
      </div>
    );
  }

  if (state.phase === 'failed') {
    return (
      <div className="hx-boot">
        <PlainWindowControls />
        <VictorMark status="ERROR" size={84} />
        <p className="hx-boot__label">Victor could not start</p>
        <p className="hx-boot__detail">{state.message}</p>
      </div>
    );
  }

  // Locked before anything else is rendered. The workspace shell mounts the
  // whole interface, so deciding this after it would mean the interface had
  // already been built and briefly shown.
  return (
    <>
      <VictorGate />
      {/* Outside the gate: a locked Victor can still be put away. */}
      <OwnWindowControls />
    </>
  );
}

/**
 * Stands between a started Victor and its interface.
 *
 * Asks once whether a passcode is set, and renders nothing until it knows -
 * the alternative is a flash of the interface before the lock appears, which
 * for a lock is the one frame that matters.
 *
 * `unlocked` is read from the Passcode instance rather than kept here, so
 * there is one answer to "is Victor unlocked" and it is the one that expires.
 */
function VictorGate() {
  const { passcode, bus } = useVictor();
  const [needed, setNeeded] = useState<boolean | null>(null);

  /*
    The pending voice challenge, if any.

    Kept here, at the gate, because the two outcomes are the gate's to
    decide: carrying on means the interface stays up, and failing means
    the lock screen replaces it. Holding this inside the interface would
    mean the thing being locked deciding when to lock itself.
  */
  const [challenge, setChallenge] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void passcode.isSet().then((set) => {
      if (!cancelled) setNeeded(set && !passcode.unlocked);
    });
    return () => {
      cancelled = true;
    };
  }, [passcode]);

  useEffect(
    () => bus.on('VOICE_CHALLENGED', ({ reason }) => setChallenge(reason)),
    [bus],
  );

  if (needed === null) return null;
  if (needed) {
    return (
      <>
        <LockScreen onUnlocked={() => setNeeded(false)} />
        <SideLocked />
      </>
    );
  }

  return (
    <>
      <VictorWorkspaceShell />
      {challenge !== null && (
        <VoiceChallenge
          reason={challenge}
          onContinue={() => setChallenge(null)}
          onLocked={() => {
            // Order matters: clear the prompt, then raise the lock, or
            // the challenge would sit on top of the lock screen.
            setChallenge(null);
            setNeeded(true);
            bus.emit('VOICE_LOCKED', { reason: 'Wrong passcode after a voice challenge.' });
          }}
        />
      )}
    </>
  );
}

function VictorWorkspaceShell() {
  const { bus, platform, conversations, screen, feed, gaming } = useVictor();
  const [consent] = useState(() => new ConsentQueue());
  /**
   * Where the thing being carried out was asked from, when it was not here.
   *
   * A reply that opens a screen opens it in this window, which may well be put
   * away. Asked for from the side chat or on a call, the window has to come
   * with it.
   */
  const from = useRef<'side' | 'call' | null>(null);
  const [sideNote, setSideNote] = useState<string | null>(null);
  /** The live view is open exactly while its panel is. */
  const [watching, setWatching] = useState(false);
  useEffect(
    () =>
      feed?.subscribe((state) => {
        setWatching(state.open);
        if (state.open && from.current !== null) void openMainWindow();
      }),
    [feed],
  );
  const [large, setLarge] = useState(false);
  /** Animations rest while a game has the machine. */
  const [easy, setEasy] = useState(false);
  useEffect(() => gaming.subscribe(setEasy), [gaming]);
  const { warnings } = useVictorState();
  const appearance = useSettings(['reduceMotion', 'accentIntensity', 'theme', 'offlineMode']);

  useEffect(() => { const clock = setTimeout(() => void fetchScreens(), 4000); return () => clearTimeout(clock); }, []);
  const [workspace, setWorkspace] = useState<WorkspaceId>('home');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  /**
   * A note a tool resolved and the Notepad should open on.
   *
   * Held here rather than inside the Notepad because the thing that resolves
   * it - "find my note about suppliers" - happens on the home screen, before
   * the Notepad is mounted.
   */
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  /**
   * Closed until asked for.
   *
   * The panel is eight rows of live detail, and open by default it was the
   * loudest thing on a screen whose point is the core in the middle. Nothing
   * is removed - the toggle is in the header and the same detail is a click
   * away - but the resting state is now the quiet one.
   */
  const [statusOpen, setStatusOpen] = useState(false);
  /**
   * Hidden until asked for, at every width.
   *
   * It used to open itself on any screen wider than 820px, and then reassert
   * that on every resize - which made a permanent navigation rail the resting
   * state of the whole interface. What Victor is meant to look like at rest is
   * the core and nothing else. The sidebar is untouched and fully functional;
   * it is reached by asking for it, or by the button in the header, which is
   * where it always was.
   */
  const [sidebarOpen, setSidebarOpen] = useState(false);

  /**
   * Escape closes the navigation panel.
   *
   * Bound only while it is open, so this adds no listener to the common case
   * and cannot swallow Escape from anything else on the screen.
   */
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  /**
   * The hotkey that stops Victor looking at the screen.
   *
   * Escape and Shift together, bound always rather than only while a frame
   * is being taken: the whole value of a stop is that it works when you
   * reach for it, and a listener that only exists while the thing is running
   * is a stop you cannot find. Harmless when nothing is running.
   *
   * It pauses rather than switching the feature off, so turning it back on
   * afterwards is one click and not a trip to settings.
   */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && event.shiftKey) screen.pause();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen]);

  /**
   * The overlay that currently owns the screen, or null.
   *
   * One at a time, deliberately: these are full-screen displays Victor brings
   * up, and two of them at once would be two things claiming to be the focus.
   */
  const [overlay, setOverlay] = useState<'time' | null>(null);
  /**
   * Which floating panels are open.
   *
   * A list rather than one at a time, because two readouts side by side is
   * the point of floating them; and names rather than objects, so opening the
   * same panel twice is not two panels.
   */
  const [panels, setPanels] = useState<readonly PanelName[]>([]);

  /**
   * Where the floating panels are.
   *
   * Held here rather than inside each panel because more than one thing
   * moves them now: a pointer on the title bar, a hand pinching one, and
   * Victor when it is asked to tidy the screen.
   */
  const panelLayout = useMemo(() => new PanelLayout(), []);

  // One light source, so every glass surface is lit from the same place.
  useAmbientLight();
  const [online, setOnline] = useState(() => platform.isOnline());

  useEffect(() => {
    return platform.onConnectivityChange((next) => {
      setOnline(next);
      bus.emit('CONNECTIVITY_CHANGED', { mode: next ? 'online' : 'offline' });
    });
  }, [platform, bus]);

  /**
   * Conversations are created lazily, on the first message. Creating one on
   * mount produced an empty conversation every time Victor opened - and two
   * under StrictMode's double-invoke - which then cluttered the history list.
   */
  const ensureConversation = useCallback(async (): Promise<string> => {
    if (conversationId) return conversationId;
    const conversation = await conversations.create();
    setConversationId(conversation.id);
    return conversation.id;
  }, [conversationId, conversations]);

  const navigate = useCallback(
    (next: WorkspaceId) => {
      if (from.current !== null) void openMainWindow();
      setWorkspace((previous) => {
        if (previous !== next) bus.emit('WORKSPACE_CHANGED', { workspace: next, previous });
        return next;
      });
      // While the sidebar is an overlay, choosing a destination should reveal it.
      if (window.innerWidth <= SIDEBAR_OVERLAY_WIDTH) setSidebarOpen(false);
    },
    [bus],
  );

  /*
    Victor asking to open a screen.

    Subscribed here because this is where `workspace` lives and where
    `navigate` already handles the overlay sidebar - a second path that
    set the state directly would skip that and leave the sidebar covering
    the screen it had just opened.

    The name is resolved before the event is emitted, so anything
    arriving here is already a real workspace id; an unknown one is
    ignored rather than guessed at.
  */
  useEffect(() => {
    return bus.on('WORKSPACE_REQUESTED', ({ workspace: wanted }) => {
      if (isWorkspaceId(wanted)) navigate(wanted);
    });
  }, [bus, navigate]);

  const newConversation = useCallback(() => {
    // Reset to a blank slate; the conversation itself is created on first send.
    setConversationId(null);
    navigate('home');
  }, [navigate]);

  /**
   * Interface changes Victor asked for.
   *
   * Applied here because this is where the interface state lives. Nothing in
   * this path touches a model: showing a panel and reading a clock are things
   * the browser does, and routing them through one would be slower and, for
   * the clock, wrong.
   */
  const applyUi = useCallback((ui: VictorResponse['ui']) => {
    if (!ui) return;
    if (ui.sidebar === 'show') setSidebarOpen(true);
    if (ui.sidebar === 'hide') setSidebarOpen(false);
    // The desktop window itself. A no-op in a browser, which is reported by
    // the bridge rather than pretended away.
    if (ui.window === 'show') void openMainWindow();
    if (ui.window === 'hide') void hideMainWindow();
    // The clock covers this whole window. Asked for beside it, the time is
    // what was wanted.
    if (ui.overlay === 'time' && from.current === 'call') {
      // He says it. The clock comes up as well only if there is a window to
      // see it in, or it would be sitting there the next time one is opened.
      void dockState().then(({ mainVisible }) => { if (mainVisible) setOverlay('time'); });
    } else if (ui.overlay === 'time' && from.current === 'side') {
      setSideNote(new Date().toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }));
    } else if (ui.overlay !== undefined) setOverlay(ui.overlay);
    if (from.current !== null && (ui.panel?.action === 'open' || ui.sidebar === 'show')) void openMainWindow();
    if (ui.panel !== undefined) {
      const { name, action } = ui.panel;
      setPanels((open) =>
        action === 'close'
          ? open.filter((entry) => entry !== name)
          : // Opening one already open is not two of it.
            open.includes(name)
            ? open
            : [...open, name],
      );
    }
  }, []);

  /**
   * Anything in the app can ask for the interface to change, through the one
   * channel. A palm facing the camera arrives here exactly as Victor's own
   * `ui` directive does.
   */
  useEffect(() => bus.on('UI_REQUESTED', (ui) => applyUi(ui)), [bus, applyUi]);

  const openNote = useCallback(
    (noteId: string) => {
      setOpenNoteId(noteId);
      navigate('notepad');
    },
    [navigate],
  );

  const openProject = useCallback(
    (projectId: string) => {
      setSelectedProjectId(projectId);
      navigate('upload-project');
    },
    [navigate],
  );

  /**
   * One turn, owned by the shell.
   *
   * Created here rather than in the home workspace because the sphere is now
   * a fixture of the shell and can start a turn from any screen. Two submit
   * paths would be two paths that agree until they do not.
   */
  const turn = useTurn({
    conversationId,
    ensureConversation,
    onNavigate: navigate,
    onOpenProject: openProject,
    onOpenNote: openNote,
    onUi: applyUi,
  });

  const saySide = async (text: string) => {
    // `turn.busy` is a render behind, and two can arrive inside one.
    if (from.current === 'side') return;
    from.current = 'side';
    setSideNote(null);
    try {
      await turn.send(text);
    } finally {
      if (from.current === 'side') from.current = null;
    }
  };

  const call = useCall(async (text, options) => {
    from.current = 'call';
    try {
      await turn.send(text, options);
    } finally {
      // Unless the side chat has taken over since.
      if (from.current === 'call') from.current = null;
    }
  }, consent);

  const openConversation = useCallback(
    (id: string) => {
      setConversationId(id);
      navigate('home');
      bus.emit('CONVERSATION_OPENED', { conversationId: id });
    },
    [navigate, bus],
  );

  useEffect(() => bus.on('CONVERSATION_REQUESTED', ({ conversationId: wanted }) => openConversation(wanted)), [bus, openConversation]);

  const descriptor = WORKSPACES[workspace];
  const forcedOffline = appearance.offlineMode === 'offline';
  const effectivelyOnline = online && !forcedOffline;

  return (
    <div
      className="hx-app"
      data-workspace={workspace}
      data-theme={appearance.theme}
      data-reduce-motion={appearance.reduceMotion || easy ? 'true' : 'false'}
      style={{ ['--hx-accent-strength' as string]: String(appearance.accentIntensity / 100) }}
    >
      {/*
        The code, announced and nothing more. Pressing it opens the
        screen where there is something to do about it.
      */}
      <StatusAlert onOpen={() => navigate('status')} />

      {/* Anything running, down the right side where the sphere is. */}
      <TimeRail />

      {/* A way to cut Victor off, while he is speaking and only then. */}
      <StopSpeaking />

      {/*
        Navigation, while it is asked for.

        The scrim is a button rather than a div with a click handler: it is a
        real dismiss control, so it is reachable by keyboard and announced as
        what it does. Escape closes it too - a panel that floats over the work
        has to be dismissible without aiming at anything.
      */}
      {sidebarOpen && (
        <>
          <button
            type="button"
            className="hx-navscrim"
            aria-label="Close navigation"
            onClick={() => setSidebarOpen(false)}
          />
          <Sidebar
            active={workspace}
            onNavigate={(id) => {
              navigate(id);
              setSidebarOpen(false);
            }}
            onNewConversation={() => {
              newConversation();
              setSidebarOpen(false);
            }}
            collapsed={false}
          />
        </>
      )}

      {/*
        Victor's sphere, a sibling of the whole main area rather than part of
        any workspace.

        Written before the main column and placed after it visually, by CSS
        order. A sphere that is a control should not be the last thing a
        keyboard finds, and putting it last in the markup is exactly what
        would do that.

        It is written after the main column and placed to its side, so it is
        on screen in Settings, in Spatial, everywhere - which is what a
        permanent sphere means. It was inside the home workspace before, which
        made it a feature of one screen.
      */}
      <CoreDock call={call} aside small={workspace === 'spatial' || workspace === 'graph' || workspace === 'molecular' || workspace === 'earth' || workspace === 'solid'} />

      <div className="hx-main">
        <TopBar
          online={effectivelyOnline}
          statusOpen={statusOpen}
          onToggleStatus={() => setStatusOpen((open) => !open)}
          onOpenHistory={() => navigate('conversations')}
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
        />

        {!FULL_BLEED.has(workspace) && (
          <div className="hx-main__head">
            <div>
              <h1 className="hx-main__title">{descriptor.title}</h1>
              <p className="hx-main__subtitle">{descriptor.subtitle}</p>
            </div>
            {!descriptor.implemented && (
              <span className="hx-phasebadge">PHASE {descriptor.phase}</span>
            )}
          </div>
        )}

        {warnings.length > 0 && workspace !== 'system' && (
          <div className="hx-notice hx-notice--warn hx-main__warning" role="alert">
            {warnings[0]}{' '}
            <button type="button" className="hx-btn hx-btn--quiet" onClick={() => navigate('system')}>
              View diagnostics
            </button>
          </div>
        )}

        <div
          className={`hx-main__body${workspace === 'home' ? ' hx-main__body--home' : ''}${
            workspace === 'notepad' ? ' hx-main__body--notepad' : ''
          }${
            workspace === 'graph' || workspace === 'molecular' || workspace === 'earth' || workspace === 'solid' ? ' hx-main__body--graph' : ''
          }`}
        >
          <WorkspaceView
            workspace={workspace}
            conversationId={conversationId}
            turn={turn}
            panelLayout={panelLayout}
            selectedProjectId={selectedProjectId}
            onSelectProject={setSelectedProjectId}
            onNavigate={navigate}
            onOpenConversation={openConversation}
            openNoteId={openNoteId}
          />
        </div>
      </div>

      {statusOpen && (
        <StatusPanel onClose={() => setStatusOpen(false)} onOpenSystem={() => navigate('system')} />
      )}

      {/* Brought up by Victor, over whatever workspace is open, and cleared
          the same way. Unmounted rather than hidden, so nothing invisible is
          left over the interface swallowing clicks. */}
      {overlay === 'time' && <TimeOverlay onClose={() => setOverlay(null)} />}

      {/*
        Floating panels, over whatever workspace is open and leaving it where
        it was - the same channel the sidebar and the clock use, for the same
        reason: none of them is navigation.
      */}
      {panels.includes('system') && (
        <FloatingPanel
          name="system"
          title="System"
          layout={panelLayout}
          initial={{ x: 90, y: 110 }}
          onClose={() => setPanels((open) => open.filter((name) => name !== 'system'))}
        >
          <SystemPanel />
        </FloatingPanel>
      )}
      {panels.includes('weather') && (
        <FloatingPanel
          name="weather"
          title="Weather"
          layout={panelLayout}
          initial={{ x: 420, y: 160 }}
          onClose={() => setPanels((open) => open.filter((name) => name !== 'weather'))}
        >
          <WeatherPanel />
        </FloatingPanel>
      )}

      {watching && feed && (
        <FloatingPanel
          name="screen"
          title="Your screen"
          layout={panelLayout}
          initial={{ x: 60, y: 140, width: 640, height: 470 }}
          onClose={() => feed.close()}
          // Folded, nobody is looking, so neither is he.
          onFold={(folded) => (folded ? feed.pause() : feed.resume())}
        >
          <ScreenPanel
            large={large}
            onSize={() => {
              const room = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
              panelLayout.place(
                'screen',
                large
                  ? { x: 60, y: 140, width: 640, height: 470 }
                  : { x: 24, y: 64, width: room.width - 48, height: room.height - 88 },
                room,
              );
              setLarge(!large);
            }}
          />
        </FloatingPanel>
      )}

      {/* While he has the mouse and keyboard, and the way to take them back. */}
      <HandsBanner />

      {/* Mounted for the whole session: it is what lets Victor ask, and until
          something can ask, every permission and every destructive action is
          refused rather than assumed. */}
      <ConsentGate queue={consent} />

      {/* The side chat's end of the line. Draws nothing here. */}
      <SideBridge
        turn={turn}
        call={call}
        conversationId={conversationId}
        note={sideNote}
        consent={consent}
        onSay={(text) => void saySide(text)}
        onNew={() => {
          setSideNote(null);
          setConversationId(null);
        }}
      />

      {/* Window-wide on purpose: "from anywhere" means not having to find the
          right screen first. */}
      <DropZone />
    </div>
  );
}
