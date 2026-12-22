/**
 * @hx/axum-persona — who AXUM is.
 *
 * The vocabulary and the prompt, nothing else. The machinery that applies them
 * is `@hx/persona`, shared with the other assistant; what is here is the part
 * that must not be shared, because it is the character.
 */
export { ADDRESS_FORMS, AXUM_ADDRESS_RATE, AXUM_VOCABULARY } from './vocabulary.js';
export { AXUM_SYSTEM_PROMPT } from './systemPrompt.js';
export { axumRegister, axumAddressWindow } from './register.js';
