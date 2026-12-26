import { useEffect, useState } from 'react';
import { BackgroundBadge } from '../components/BackgroundBadge.js';
import { Icon } from '../components/Icon.js';
import { useVictor, useSettings } from '../VictorProvider.js';
import type { CameraSnapshot } from '../../camera/CameraManager.js';
import { getModelOrDefault } from '../../models/catalog.js';

interface TopBarProps {
  online: boolean;
  statusOpen: boolean;
  onToggleStatus: () => void;
  onOpenHistory: () => void;
  onToggleSidebar: () => void;
}

/**
 * Main workspace header: identity, live connectivity, and the History / Voice /
 * status-panel controls from the reference layout.
 */
export function TopBar({
  online,
  statusOpen,
  onToggleStatus,
  onOpenHistory,
  onToggleSidebar,
}: TopBarProps) {
  const settings = useSettings(['speechToTextProvider', 'languageModel']);
  const voiceLocked = settings.speechToTextProvider === 'none';

  // The active-camera indicator lives in the top bar, not on the camera screen,
  // so it stays visible wherever the user navigates while the device is live
  // (spec 10: a visible camera-active indicator is mandatory).
  const { camera, screen, feed, glances } = useVictor();
  const [cameraState, setCameraState] = useState<CameraSnapshot>(() => camera.snapshot);
  useEffect(() => camera.subscribe(setCameraState), [camera]);

  /**
   * The same indicator, for the same reason, for the screen.
   *
   * Beside the camera one and not on the settings screen: a thing that is
   * reading your display has to be visible from wherever you happen to be,
   * and it has to be one click from stopping. `looking` is set after a frame
   * was actually taken, so this light means Victor looked - not that Victor
   * was configured to.
   */
  const [screenLooking, setScreenLooking] = useState(false);
  useEffect(() => screen.subscribe((state) => setScreenLooking(state.looking)), [screen]);

  /** The live view, and a look taken to answer a question. */
  const [live, setLive] = useState(false);
  useEffect(() => feed?.subscribe((state) => setLive(state.open && !state.paused)), [feed]);
  const [glanced, setGlanced] = useState(false);
  useEffect(() => {
    let timer = 0;
    const stop = glances.subscribe(() => {
      setGlanced(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setGlanced(false), 6000);
    });
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [glances]);

  return (
    <header className="hx-topbar">
      <div className="hx-topbar__left">
        <button
          type="button"
          className="hx-iconbtn hx-topbar__menu"
          onClick={onToggleSidebar}
          aria-label="Toggle navigation"
        >
          <Icon name="menu" size={18} />
        </button>
        <span className="hx-topbar__brand">VICTOR</span>
        {cameraState.live && (
          <button
            type="button"
            className="hx-camlive hx-camlive--button"
            onClick={() => camera.stop('indicator')}
            title="The camera is on. Click to turn it off."
          >
            <span className="hx-camlive__dot" aria-hidden="true" />
            CAMERA ON
          </button>
        )}
        {screenLooking && (
          <button
            type="button"
            className="hx-camlive hx-camlive--button"
            onClick={() => screen.pause()}
            title="Victor is looking at your screen. Click to stop."
          >
            <span className="hx-camlive__dot" aria-hidden="true" />
            SCREEN ON
          </button>
        )}
        {live ? (
          <button
            type="button"
            className="hx-camlive hx-camlive--button"
            onClick={() => feed?.close()}
            title="Your screen is being shown live. Click to stop."
          >
            <span className="hx-camlive__dot" aria-hidden="true" />
            SCREEN LIVE
          </button>
        ) : (
          glanced && (
            <span className="hx-camlive" title="Victor just looked at your screen, once.">
              <span className="hx-camlive__dot" aria-hidden="true" />
              LOOKED AT SCREEN
            </span>
          )
        )}
        <span className={`hx-conn hx-conn--${online ? 'online' : 'offline'}`}>
          <span className={`hx-dot hx-dot--${online ? 'ok' : 'warn'}`} aria-hidden="true" />
          {online ? 'ONLINE' : 'OFFLINE'}
        </span>

        {/*
          Which brain is answering, on screen rather than two clicks away.
          Victor can be told to switch by voice mid-conversation, and a
          switch you cannot see is one you have to remember you made.

          It is the chosen model, which is a setting and therefore a wish.
          The Status panel reports what actually answered; this says what
          was asked for, and the title says so rather than letting the two
          be mistaken for each other.
        */}
        <span className="hx-conn hx-conn--model" title={'The model Victor is set to use. Say "use Nano" or "use Flash" to change it.'}>
          {getModelOrDefault(settings.languageModel).name}
        </span>
      </div>

      <div className="hx-topbar__right">
        {/*
          Background work, as a count only. It renders nothing at all
          when there is none, so the quiet case stays quiet.
        */}
        <BackgroundBadge />

        <button type="button" className="hx-topbtn" onClick={onOpenHistory}>
          <Icon name="clock" size={16} />
          <span>History</span>
        </button>

        <button
          type="button"
          className={`hx-topbtn${voiceLocked ? ' hx-topbtn--locked' : ''}`}
          onClick={onToggleStatus}
          title={
            voiceLocked
              ? 'Voice is locked: no speech provider is configured. Choose one in Settings under Voice.'
              : 'Voice pipeline arrives in phase 5.'
          }
          aria-label="Voice"
        >
          <Icon name="microphone" size={16} />
          <span>Voice</span>
        </button>

        <button
          type="button"
          className="hx-iconbtn"
          onClick={onToggleStatus}
          aria-pressed={statusOpen}
          aria-label={statusOpen ? 'Hide status panel' : 'Show status panel'}
        >
          <Icon name="panel" size={18} />
        </button>
      </div>
    </header>
  );
}
