/**
 * @hx/persona — keeping a voice when the words come from a model.
 *
 * The mechanism only. Which phrases count as wrong is each assistant's own
 * business and is supplied as a vocabulary, because the whole difference
 * between two characters lives in that list.
 */
export type {
  RegisterFault,
  RegisterFinding,
  RepairedReply,
  RegisterVocabulary,
  Register,
  RepairOptions,
} from './register.js';
export { createRegister } from './register.js';

export type { AddressWindowOptions } from './address.js';
export { AddressWindow } from './address.js';
