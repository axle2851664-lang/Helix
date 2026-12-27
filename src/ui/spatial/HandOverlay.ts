import type { GestureFrame, TrackedHand } from '../../gestures/types.js';
import { PINCH_ENGAGE, PINCH_RELEASE } from '../../gestures/recognize.js';
import { readPoint } from '../../gestures/vocabulary.js';

const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]] as const;

/**
 * What Victor sees of your hands, drawn over them.
 *
 * There was nothing to say where he thought a hand was, so a pinch that missed
 * could have missed by a hair or by a foot. The ring is where the next pinch
 * will take hold. It closes as the fingers do, and is full while they hold.
 *
 * Straight onto a canvas and not through React: it moves on every frame.
 */
export class HandOverlay {
  readonly #canvas: HTMLCanvasElement;
  readonly #toStage: (point: { x: number; y: number }) => { x: number; y: number };

  constructor(canvas: HTMLCanvasElement, toStage: (point: { x: number; y: number }) => { x: number; y: number }) {
    this.#canvas = canvas;
    this.#toStage = toStage;
  }

  clear(): void {
    this.#canvas.getContext('2d')?.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
  }

  draw(frame: GestureFrame, paused: boolean): void {
    const context = this.#canvas.getContext('2d');
    if (context === null) return;
    const ratio = window.devicePixelRatio || 1;
    const width = this.#canvas.clientWidth;
    const height = this.#canvas.clientHeight;
    if (this.#canvas.width !== Math.round(width * ratio) || this.#canvas.height !== Math.round(height * ratio)) {
      this.#canvas.width = Math.round(width * ratio);
      this.#canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    frame.hands.forEach((hand, index) => this.#hand(context, hand, width, height, index === 0, paused));
  }

  #hand(context: CanvasRenderingContext2D, hand: TrackedHand, width: number, height: number, leading: boolean, paused: boolean): void {
    const at = (index: number) => {
      const point = hand.landmarks[index];
      const on = this.#toStage(point ?? hand.palm);
      return { x: on.x * width, y: on.y * height };
    };
    const strength = (hand.seen ? 1 : 0.4) * (paused ? 0.35 : 1);
    context.lineWidth = 2;
    context.strokeStyle = `rgba(255, 255, 255, ${0.34 * strength})`;
    for (const bone of BONES) {
      context.beginPath();
      bone.forEach((joint, i) => {
        const { x, y } = at(joint);
        if (i === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.stroke();
    }
    context.fillStyle = `rgba(255, 255, 255, ${0.75 * strength})`;
    for (const tip of [4, 8, 12, 16, 20]) {
      const { x, y } = at(tip);
      context.beginPath();
      context.arc(x, y, 3, 0, Math.PI * 2);
      context.fill();
    }
    if (hand.shape === null || paused) return;

    const pointing = leading && readPoint(hand).present;
    const [thumb, index] = [at(4), at(8)];
    const where = pointing ? index : { x: (thumb.x + index.x) / 2, y: (thumb.y + index.y) / 2 };
    const open = Math.max(0, Math.min(1, (hand.shape.gap - PINCH_ENGAGE * 0.5) / (PINCH_RELEASE * 1.4 - PINCH_ENGAGE * 0.5)));
    const holding = hand.pinching === true;
    context.beginPath();
    context.arc(where.x, where.y, holding ? 9 : pointing ? 7 : 11 + open * 20, 0, Math.PI * 2);
    context.lineWidth = holding ? 3 : 2;
    context.strokeStyle = `rgba(255, 58, 82, ${(holding || pointing ? 1 : 0.95 - open * 0.6) * strength})`;
    context.stroke();
    if (holding || pointing) {
      context.fillStyle = `rgba(232, 36, 60, ${(holding ? 0.85 : 0.35) * strength})`;
      context.fill();
    }
  }
}
