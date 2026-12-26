import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon.js';
import { useVictor } from '../VictorProvider.js';
import { toUserMessage } from '../../core/VictorError.js';
import { SpatialScene } from '../../spatial/SpatialScene.js';
import { GestureController } from '../../spatial/GestureController.js';
import { GestureBridge } from '../../spatial/GestureBridge.js';
import type { PanelLayout } from '../../windows/PanelLayout.js';
import type { Turn } from '../chat/useTurn.js';
import type { GestureEvent } from '../../gestures/stability.js';
import { describeHand, type HandReport } from '../../gestures/diagnostics.js';
import { MediaPipeGestureProvider } from '../../gestures/MediaPipeGestureProvider.js';
import { SpatialStage } from './SpatialStage.js';
import { spatialActions, SPATIAL_ACTION_IDS } from '../../actions/spatial.js';
import type { CameraSnapshot } from '../../camera/CameraManager.js';
import type { ProjectSummary } from '../../projects/types.js';
import type { ActionDefinition } from '../../actions/action.js';

/**
 * Spatial mode: objects manipulated by hand over the camera view (spec 11, 12).
 *
 * Hand tracking runs on this machine - the MediaPipe runtime and model are
 * served from Victor's own origin, so camera frames are never transmitted.
 *
 * Tracking is opt-in and separate from the camera: the camera can run without
 * tracking, and turning tracking off leaves the preview alone. Mouse control
 * works throughout, whether tracking is on or not.
 */
/** What each gesture is called on screen, so the read-out is readable. */
const GESTURE_LABELS: Record<GestureEvent['name'], string> = {
  pinch: 'Pinch',
  'two-hand-pinch': 'Both hands pinching',
  'double-pinch': 'Double pinch',
  'open-palm': 'Open palm',
  fist: 'Closed fist',
  swipe: 'Swipe',
  rotate: 'Rotate',
  point: 'Pointing',
  'pinch-hold': 'Pinch held',
  'palm-forward': 'Palm to camera',
};

export function SpatialWorkspace({
  panelLayout,
  turn,
}: {
  panelLayout?: PanelLayout;
  turn: Turn;
}) {
  const { camera, projects, logger, bus, actions, runner, imageResults, voice } = useVictor();

  const videoRef = useRef<HTMLVideoElement>(null);
  const providerRef = useRef<MediaPipeGestureProvider | null>(null);

  // One scene and controller for the lifetime of the workspace.
  const scene = useMemo(() => new SpatialScene(bus), [bus]);
  const controller = useMemo(() => new GestureController({ scene }), [scene]);

  /**
   * The stage's actions exist only while the stage does, because they hold
   * this scene. Registering them centrally rather than keeping a private list
   * is what lets the palm-out menu - and anything else that asks the registry
   * what applies to an object - see them without knowing about this file.
   */
  const [objectActions, setObjectActions] = useState<readonly ActionDefinition[]>([]);

  useEffect(() => {
    actions.registerAll(spatialActions(scene));
    // Read back rather than using the list we just built: what the menu shows
    // is whatever the registry says applies, so an action registered anywhere
    // else appears here too.
    setObjectActions(actions.forTarget('spatial-object'));
    return () => {
      actions.unregisterAll(SPATIAL_ACTION_IDS);
      setObjectActions([]);
    };
  }, [actions, scene]);

  const [cameraState, setCameraState] = useState<CameraSnapshot>(() => camera.snapshot);
  const [tracking, setTracking] = useState(false);
  const [loadingModel, setLoadingModel] = useState(false);
  const [handsSeen, setHandsSeen] = useState(0);
  const [lastGesture, setLastGesture] = useState<GestureEvent | null>(null);
  const [gesturesPaused, setGesturesPaused] = useState(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [pointAt, setPointAt] = useState<{ x: number; y: number } | null>(null);
  const [performanceMode, setPerformanceMode] = useState(false);
  const [report, setReport] = useState<HandReport | null>(null);
  const [showNumbers, setShowNumbers] = useState(false);
  /** Last time the read-out was refreshed, so it stays readable. */
  const reportedAt = useRef(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [projectList, setProjectList] = useState<ProjectSummary[]>([]);

  useEffect(() => camera.subscribe(setCameraState), [camera]);
  useEffect(() => {
    void projects.listProjects().then(setProjectList);
  }, [projects]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = camera.stream;
    if (camera.stream) void video.play().catch(() => undefined);
  }, [cameraState.live, camera]);

  /**
   * Held in a ref for the same reason the handlers are: the bridge is built
   * once, and rebuilding it to pick up a new function identity would throw
   * away the gesture state partway through a gesture.
   */
  const askRef = useRef(turn.send);
  askRef.current = turn.send;

  const say = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 7000);
  }, []);

  /**
   * The bridge owns the discrete gestures; the controller keeps the drag.
   * Handlers are read from a ref so the bridge is not rebuilt - and its
   * gesture state not thrown away - every time this component re-renders.
   */
  const bridge = useMemo(
    () =>
      new GestureBridge({
        scene,
        controller,
        // When panels are open, a hand over one moves the panel rather than
        // whatever is on the stage behind it.
        ...(panelLayout ? { panels: panelLayout } : {}),
        handlers: {
          onGesture: (event) => setLastGesture(event),
          onPausedChange: setGesturesPaused,
          onHighlight: setHighlighted,
          onPointAt: setPointAt,
          onSwitchWorkspace: (direction) => {
            // Reported, not acted on. There is no second stage to switch to
            // yet, and a swipe that silently did nothing would be worse than
            // one that says so.
            say(
              direction === 'left'
                ? 'Swipe left. There is no workspace to the left of this one yet.'
                : 'Swipe right. There is no workspace to the right of this one yet.',
            );
          },
          onMagnify: (objectId) => {
            if (!objectId) return;
            const object = scene.get(objectId);
            if (object) scene.setScale(objectId, object.scale * 1.4);
          },
          onExplain: (objectId) => {
            // Gesture 3's second half. The first pinch magnifies; holding the
            // second asks Victor about what is under the hand. It goes down
            // the same path as typing the question, so the answer is a real
            // answer from the real model and lands in the real conversation -
            // spoken aloud, because the user is looking at the stage and not
            // at the transcript.
            const object = objectId ? scene.get(objectId) : null;
            if (!object) {
              say('Nothing is selected to explain.');
              return;
            }
            say(`Asking Victor about ${object.label}.`);
            void askRef.current(`Tell me about ${object.label}.`, { speak: { say: (reply) => voice.speak(reply), wanted: () => true } });
          },
          onOpenInterface: () => {
            // Through the same channel Victor's own replies use, so there is
            // one answer to whether the navigation is open.
            bus.emit('UI_REQUESTED', { sidebar: 'show' });
          },
        },
      }),
    // `say` is stable, and the bus is for the lifetime of the app.
    [scene, controller, bus, say, panelLayout],
  );

  const stopTracking = useCallback(() => {
    providerRef.current?.stop();
    setTracking(false);
    setHandsSeen(0);
    setLastGesture(null);
    setGesturesPaused(false);
    setHighlighted(null);
    setPointAt(null);
    bridge.reset();
  }, [bridge]);

  // Release the camera, the model and its GPU resources on the way out.
  useEffect(
    () => () => {
      providerRef.current?.dispose();
      providerRef.current = null;
      camera.stop('left-workspace');
    },
    [camera],
  );

  const toggleCamera = async () => {
    if (cameraState.live) {
      stopTracking();
      camera.stop('user');
      return;
    }
    try {
      await camera.start();
    } catch (error) {
      say(toUserMessage(error));
    }
  };

  const toggleTracking = async () => {
    if (tracking) {
      stopTracking();
      return;
    }

    const video = videoRef.current;
    if (!video || !cameraState.live) {
      say('The camera must be running before I can track your hands.');
      return;
    }

    const provider = providerRef.current ?? new MediaPipeGestureProvider();
    providerRef.current = provider;

    const availability = provider.isAvailable();
    if (!availability.available) {
      say(availability.reason ?? 'Hand tracking is unavailable.');
      return;
    }

    setLoadingModel(true);
    try {
      provider.performanceMode = performanceMode;
      await provider.start(video, (frame) => {
        setHandsSeen(frame.hands.length);
        bridge.update(frame);

        // Five times a second, not sixty: these are numbers for a person to
        // read, and at frame rate they are an unreadable blur.
        const hand = frame.hands[0];
        if (hand && frame.timestamp - reportedAt.current > 200) {
          reportedAt.current = frame.timestamp;
          setReport(describeHand(hand));
        } else if (!hand) {
          setReport(null);
        }
      });
      setTracking(true);
    } catch (error) {
      // The most likely cause is the model not having been fetched.
      say(toUserMessage(error));
      logger.warn('Hand tracking could not start.', error);
    } finally {
      setLoadingModel(false);
    }
  };

  /**
   * Put the last image search onto the stage.
   *
   * Reuses the scene, the pinch gesture and the palm-out menu exactly as a
   * project's images do - an image result is a spatial object like any other,
   * which is what stops this being a second spatial system. The source page is
   * kept on the object so the menu can offer to open it.
   */
  const placeSearchResults = () => {
    const outcome = imageResults.outcome;
    if (!outcome || outcome.results.length === 0) {
      say('There are no image results to place. Search for some first.');
      return;
    }

    let index = 0;
    // Thumbnails, not full files: a stage of full-resolution images is tens of
    // megabytes and stutters when dragged.
    for (const result of outcome.results.slice(0, 12)) {
      scene.add({
        label: result.title,
        x: 0.2 + (index % 4) * 0.2,
        y: 0.25 + Math.floor(index / 4) * 0.25,
        scale: 1,
        rotation: 0,
        src: result.thumbnailUrl,
        sourceUrl: result.sourceUrl,
      });
      index += 1;
    }
    say(`${index} placed on the stage. Pinch to move them.`);
  };

  /** Put a project's images onto the stage so there is something to grab. */
  const loadProject = async (projectId: string) => {
    const assets = await projects.listAssets(projectId);
    const images = assets.filter((asset) => asset.kind === 'image');

    if (images.length === 0) {
      say('That project holds no images to place on the stage.');
      return;
    }

    let index = 0;
    for (const asset of images.slice(0, 6)) {
      const data = await projects.getAssetData(asset.id);
      if (!data) continue;
      const blob = data instanceof Blob ? data : new Blob([data], { type: asset.mimeType });
      scene.add({
        label: asset.fileName,
        // Spread across the stage so they do not stack on one another.
        x: 0.25 + (index % 3) * 0.25,
        y: 0.3 + Math.floor(index / 3) * 0.3,
        scale: 1,
        rotation: 0,
        assetId: asset.id,
        projectId,
        src: URL.createObjectURL(blob),
      });
      index += 1;
    }
  };

  return (
    <div className="hx-page">
      {notice && (
        <div className="hx-notice hx-notice--warn" role="status">
          {notice}
        </div>
      )}

      <SpatialStage
        scene={scene}
        controller={controller}
        videoRef={videoRef}
        cameraLive={cameraState.live}
        actions={objectActions}
        highlightedId={highlighted}
        pointAt={pointAt}
        onRun={(actionId, objectId) => {
          // The menu closes as the action starts. Any question it raises is
          // asked by the consent dialog, which must not be behind a menu.
          controller.dismissMenu();
          void runner.run(actionId, { objectId }).then((result) => {
            // A refusal is the user's own answer and needs no announcement;
            // a failure is something they could not have expected.
            if (result.status === 'failed') say(result.message);
          });
        }}
      />

      <section className="hx-panel">
        <div className="hx-field__actions">
          <button type="button" className="hx-btn" onClick={() => void toggleCamera()}>
            <Icon name={cameraState.live ? 'close' : 'gesture'} size={15} />
            {cameraState.live ? 'Turn off camera' : 'Turn on camera'}
          </button>

          <button
            type="button"
            className="hx-btn"
            disabled={!cameraState.live || loadingModel}
            onClick={() => void toggleTracking()}
          >
            <Icon name="gesture" size={15} />
            {loadingModel ? 'Loading model...' : tracking ? 'Stop hand tracking' : 'Start hand tracking'}
          </button>

          <button type="button" className="hx-btn hx-btn--quiet" onClick={placeSearchResults}>
            <Icon name="image" size={15} /> Place image results
          </button>

          <button
            type="button"
            className="hx-btn hx-btn--quiet"
            onClick={() =>
              scene.add({
                label: `Object ${scene.objects.length + 1}`,
                x: 0.5,
                y: 0.5,
                scale: 1,
                rotation: 0,
              })
            }
          >
            <Icon name="plus" size={15} /> Add test object
          </button>

          <button
            type="button"
            className="hx-btn hx-btn--quiet"
            aria-pressed={showNumbers}
            onClick={() => setShowNumbers((on) => !on)}
          >
            <Icon name="gesture" size={15} />
            {showNumbers ? 'Hide the numbers' : 'Show the numbers'}
          </button>

          <button
            type="button"
            className="hx-btn hx-btn--quiet"
            aria-pressed={performanceMode}
            onClick={() => {
              const next = !performanceMode;
              setPerformanceMode(next);
              // Takes effect immediately on a running tracker, not at the
              // next restart: the point of the switch is the frame after it.
              if (providerRef.current) providerRef.current.performanceMode = next;
            }}
          >
            <Icon name="gesture" size={15} />
            {performanceMode ? 'Performance mode on' : 'Performance mode'}
          </button>

          {tracking && (
            <span className={`hx-track${handsSeen > 0 ? ' hx-track--seen' : ''}`}>
              <span className={`hx-dot hx-dot--${handsSeen > 0 ? 'ok' : 'off'}`} />
              {handsSeen === 0
                ? 'Tracking, no hands in view'
                : `${handsSeen} ${handsSeen === 1 ? 'hand' : 'hands'} tracked`}
            </span>
          )}
        </div>

        {tracking && showNumbers && (
          <div className="hx-gnum">
            {report ? (
              <>
                <ul className="hx-gnum__list">
                  {report.readings.map((reading) => (
                    <li
                      key={reading.label}
                      className={`hx-gnum__row${
                        reading.pass === undefined
                          ? ''
                          : reading.pass
                            ? ' hx-gnum__row--pass'
                            : ' hx-gnum__row--fail'
                      }`}
                    >
                      <span className="hx-gnum__label">{reading.label}</span>
                      <span className="hx-gnum__value">{reading.value.toFixed(2)}</span>
                      <span className="hx-gnum__want">
                        {reading.threshold === undefined
                          ? ''
                          : `${reading.direction === 'below' ? '<' : '\u2265'} ${reading.threshold}`}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="hx-gnum__present">
                  {report.present.length === 0
                    ? 'No shape recognised on this frame.'
                    : `Reading: ${report.present.join(', ')}`}
                </p>
              </>
            ) : (
              <p className="hx-muted">No hand in view.</p>
            )}
          </div>
        )}

        {tracking && (
          <div className="hx-gread" role="status" aria-live="polite">
            {gesturesPaused ? (
              <span className="hx-gread__paused">
                Gestures paused. Close your fist again to resume.
              </span>
            ) : lastGesture ? (
              <span className="hx-gread__last">
                <span className="hx-gread__name">{GESTURE_LABELS[lastGesture.name]}</span>
                <span className="hx-gread__hand">
                  {lastGesture.hand === 'unknown' ? 'hand' : `${lastGesture.hand} hand`}
                </span>
                <span className="hx-gread__conf">
                  {Math.round(lastGesture.confidence * 100)}%
                </span>
              </span>
            ) : (
              <span className="hx-muted">No gesture recognised yet.</span>
            )}
          </div>
        )}

        {projectList.length > 0 && (
          <div className="hx-field__actions">
            <select
              className="hx-select hx-select--inline"
              defaultValue=""
              aria-label="Load a project onto the stage"
              onChange={(event) => {
                if (event.target.value) void loadProject(event.target.value);
                event.target.value = '';
              }}
            >
              <option value="">Place a project&rsquo;s images&hellip;</option>
              {projectList.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      <section className="hx-panel">
        <h2 className="hx-panel__title">How to use it</h2>
        <ul className="hx-list">
          <li>
            <strong>Pinch</strong> thumb and forefinger over an object to grab it, then move your
            hand to drag it. Opening your hand releases it.
          </li>
          <li>
            <strong>Hold an open palm</strong> over an object for a moment to open its menu. A
            ring fills to show the wait, so a passing hand does not trigger it. The menu lists
            only what can actually be done to that object, and Delete asks before it acts.
          </li>
          <li>
            <strong>Both hands pinching</strong> resizes the selected object, and turning them
            rotates it. The gesture is confirmed once, then follows your hands until you let go.
          </li>
          <li>
            <strong>Point</strong> with your index finger to highlight what it is over. A highlight
            is only a hint - pointing never selects, so the next gesture cannot act on whatever
            your finger last crossed.
          </li>
          <li>
            <strong>Double pinch</strong> magnifies an object. <strong>Palm to the camera</strong>{' '}
            opens the navigation panel. <strong>Swipe sideways</strong> asks for the next
            workspace; there is only this one so far, and it says so rather than doing nothing.
          </li>
          <li>
            <strong>Close your fist</strong> to pause gestures, and again to resume. While paused
            nothing is acted on, including the gesture you were mid-way through.
          </li>
          <li>
            <strong>Mouse:</strong> drag to move, right-click for the same menu. This works whether
            hand tracking is running or not.
          </li>
        </ul>
        <p className="hx-settings__note">
          No gesture fires from a single frame. Each one has to hold its shape across several
          frames, and the poses that commit to something - an open palm, a palm to the camera, a
          fist - also have to be held for a moment. Recognition accuracy against your own hands,
          in your own light, is something only you can measure; the figures beside each gesture
          above are its confidence, so you can see what Victor thought it saw.
        </p>
        <p className="hx-settings__note">
          Hand tracking runs entirely on this machine. The runtime and model are served from Victor
          itself, so camera frames are never sent anywhere.
        </p>
      </section>
    </div>
  );
}
