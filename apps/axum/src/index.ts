/**
 * AXUM's own wiring.
 *
 * Nothing here is shared with the other assistant. What is shared lives in
 * `packages/`, and this is the application that binds it: AXUM's startup
 * sequence, and in time its settings, tools and interface.
 */
export type {
  StartupStage,
  StartupFailure,
  StartupState,
  StartupEffects,
  DriveConfig,
  Profile,
  EngineOutcome,
} from './startup.js';
export { AxumStartup, STARTUP_STAGES, SUPPORTED_CONFIG_VERSION } from './startup.js';
