import { momentInWords, momentOfReaction, momentOfSimulation, momentOfStill, type Moment } from '../molecular/aware/moment.js';
import type { ReactionPlay } from '../molecular/aware/ReactionPlay.js';
import type { Molecule } from '../molecular/molecule.js';
import type { Simulation } from '../molecular/md/Simulation.js';
import { momentOfMix, type Mix } from '../molecular/mix/Mix.js';
import { momentOfTrial } from '../molecular/outdoors/say.js';
import type { Trial } from '../molecular/outdoors/Trial.js';
import { momentOfYard, type Yard } from '../molecular/outdoors/yard.js';
import { momentOfReal } from '../molecular/real/moment.js';
import type { RealPlay } from '../molecular/real/RealPlay.js';
import type { Measured } from '../solid/measure.js';
import type { Stuff, Style } from '../solid/SolidDesk.js';
import type { Solid } from '../solid/solid.js';

/**
 * Something on the stage that is not a picture: the very object that the 3D or the
 * Molecular screen made, and not a copy of how it looked. A simulation that is running
 * there is the one that is running here.
 */
export type Live =
  | { readonly kind: 'molecule'; readonly molecule: Molecule }
  | { readonly kind: 'simulation'; readonly run: Simulation }
  | { readonly kind: 'reaction'; readonly play: ReactionPlay }
  | { readonly kind: 'solid'; readonly solid: Solid; readonly size: Measured; /** Millimetres in one of its units, where that is known. */ readonly mm: number | null; readonly style: Style; readonly stuff: Stuff | null }
  | { readonly kind: 'world'; readonly of: 'trial'; readonly it: Trial }
  | { readonly kind: 'world'; readonly of: 'yard'; readonly it: Yard }
  | { readonly kind: 'world'; readonly of: 'mix'; readonly it: Mix }
  | { readonly kind: 'world'; readonly of: 'real'; readonly it: RealPlay };

/** It is in 3D, and can be looked at from any side. The others are scenes, or are laid out to be seen from the front. */
export const canTurn = (it: Live): boolean => it.kind === 'molecule' || it.kind === 'simulation' || it.kind === 'solid';
/** What the bench would put an end to when it goes on to something else. Null where there is nothing to end. */
export const engine = (it: Live): object | null => (it.kind === 'simulation' ? it.run : it.kind === 'reaction' ? it.play : it.kind === 'world' ? it.it : null);
export const canPlay = (it: Live | undefined): boolean => it !== undefined && (it.kind === 'simulation' || it.kind === 'reaction' || it.kind === 'world' || (it.kind === 'solid' && it.solid.motions.length > 0));
/** Going on by itself. Of a thing with parts that move, the stage knows that and not the thing. */
export function playing(it: Live): boolean {
  if (it.kind === 'simulation') return it.run.phase === 'running' || it.run.phase === 'settling' || it.run.replaying;
  if (it.kind === 'reaction') return it.play.playing;
  if (it.kind !== 'world') return false;
  return it.it.playing || (it.of === 'trial' && (it.it.stretching || it.it.pull?.replaying === true));
}
export function pause(it: Live): void {
  if (it.kind === 'simulation') it.run.pause();
  else if (it.kind === 'reaction') it.play.pause();
  else if (it.kind === 'world') { it.it.pause(); if (it.of === 'trial') { if (it.it.stretching) it.it.stretchTo(it.it.pulled); it.it.pull?.hold(); } }
}
/** On from where it is, or from the beginning where it had come to its end. */
export function play(it: Live): void {
  if (it.kind === 'simulation') { if (it.run.phase === 'paused') it.run.resume(); else if (it.run.phase === 'done' && !it.run.replaying) it.run.replay(); }
  else if (it.kind === 'reaction') it.play.play();
  else if (it.kind === 'world') {
    if (it.of !== 'trial') it.it.play();
    else if (it.it.view === 'stretch') it.it.stretch();
    else if (it.it.view === 'pull') it.it.pull?.replay();
    else it.it.play();
  }
}
export function again(it: Live): void {
  if (it.kind === 'simulation') { if (it.run.frames.length > 1) { it.run.seek(0); it.run.replay(); } }
  else if (it.kind === 'reaction') { it.play.seek(0); it.play.play(); }
  else if (it.kind === 'world') { if (it.of === 'mix' || it.of === 'yard') it.it.seek(0); else if (it.of === 'real') it.it.seek(0); else if (it.it.view === 'outside') it.it.change({ months: 0 }); play(it); }
}
/** What it shows at this moment, from the very object it is drawn from. */
export function momentOf(it: Live, title: string): Moment | null {
  if (it.kind === 'molecule') return momentOfStill(title, it.molecule);
  if (it.kind === 'simulation') return momentOfSimulation(it.run);
  if (it.kind === 'reaction') return momentOfReaction(it.play);
  if (it.kind === 'world') return it.of === 'trial' ? momentOfTrial(it.it) : it.of === 'yard' ? momentOfYard(it.it) : it.of === 'mix' ? momentOfMix(it.it) : momentOfReal(it.it);
  return null;
}
const sides = ({ size, mm }: Extract<Live, { kind: 'solid' }>): string => (mm === null ? '' : `, ${[0, 1, 2].map((k) => Number(((size.high[k]! - size.low[k]!) * mm / 10).toPrecision(3))).join(' by ')} centimetres in real life`);
/** In a few words, for saying what is there. */
export function sort(it: Live): string {
  if (it.kind === 'molecule') return 'a molecule in 3D';
  if (it.kind === 'simulation') return `a simulation, atom by atom, which is ${it.run.phase === 'settling' ? 'still settling' : it.run.phase === 'running' ? 'running' : it.run.replaying ? 'being played back' : it.run.phase === 'paused' ? 'paused' : it.run.phase === 'failed' ? 'broken off' : 'finished'}`;
  if (it.kind === 'reaction') return 'a picture of which atoms end up together in a reaction, and not a simulation of it';
  if (it.kind === 'solid') return `a thing in 3D${sides(it)}`;
  return { trial: 'a test of how strong it is and what the weather does to it', yard: 'a test of it outside in the real world', mix: 'a mix, and what becomes of it', real: 'the two of them in a glass, as it would be in real life' }[it.of];
}
/** And in full, for a model that is asked about it. */
export function inFull(it: Live, title: string): string {
  const moment = momentOf(it, title);
  return moment === null ? sort(it) : `${sort(it)}.\n${momentInWords(moment)}`;
}
