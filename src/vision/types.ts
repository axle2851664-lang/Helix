import type { Facts } from '../photos/taken.js';

/**
 * A picture that Victor has been given to look at.
 *
 * Made smaller and drawn afresh before anything else is done with it. That is
 * not only for the size: a photograph carries where and when it was taken and
 * by what, and none of that is in the one that is drawn.
 */
export interface Picture {
  readonly id: string;
  readonly name: string;
  /** `data:image/jpeg;base64,...`, as it would be sent. */
  readonly address: string;
  readonly width: number;
  readonly height: number;
  /** When it was taken and where, read before that was left out of the one that is drawn. It stays here. */
  readonly facts?: Facts;
  /** About how large it is on its way out. */
  readonly bytes: number;
}
/** Who would look at it. Named before it is sent, and nobody else is sent it. */
export interface Looker {
  readonly model: string;
  readonly name: string;
  readonly provider: string;
  readonly local: boolean;
}
export type WhoLooks = { readonly looker: Looker } | { readonly reason: string };
