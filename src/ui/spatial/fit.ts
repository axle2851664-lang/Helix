/**
 * Where something the camera saw is on the stage.
 *
 * The picture fills the stage and is cut to fit, so unless the two are the same
 * shape its edges are not the stage's edges. They were treated as though they
 * were, and on a stage of any other shape everything was beside the hand.
 */
export interface Size {
  readonly width: number;
  readonly height: number;
}

export function onStage(point: { x: number; y: number }, picture: Size, stage: Size): { x: number; y: number } {
  const seen = { x: 1 - point.x, y: point.y };
  if (picture.width <= 0 || picture.height <= 0 || stage.width <= 0 || stage.height <= 0) return seen;
  const scale = Math.max(stage.width / picture.width, stage.height / picture.height);
  const across = (picture.width * scale) / stage.width;
  const down = (picture.height * scale) / stage.height;
  return { x: (seen.x - 0.5) * across + 0.5, y: (seen.y - 0.5) * down + 0.5 };
}
