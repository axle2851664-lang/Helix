import { AddressWindow, createRegister } from '@hx/persona';
import type { Register } from '@hx/persona';

import { ADDRESS_FORMS, AXUM_ADDRESS_RATE, AXUM_VOCABULARY } from './vocabulary.js';

/**
 * AXUM's register checker, built once from AXUM's vocabulary.
 *
 * Exported as a ready instance rather than a factory because there is exactly
 * one AXUM. A factory would invite a caller to build a second one with a
 * tweaked vocabulary, which is how an assistant ends up with two voices.
 */
export const axumRegister: Register = createRegister(AXUM_VOCABULARY);

/**
 * AXUM's address cadence.
 *
 * A module-level instance, which is deliberate and has one consequence worth
 * naming: the rate is measured across a session rather than per conversation.
 * That is the right scope — the thing being avoided is the user noticing a
 * tic, and a user notices across a whole sitting, not per thread.
 */
export const axumAddressWindow = new AddressWindow({
  rate: AXUM_ADDRESS_RATE,
  forms: ADDRESS_FORMS,
});
