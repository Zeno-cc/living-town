// 键盘映射与方向合成（纯函数，不依赖 Phaser）。

export type MoveDirection = 'up' | 'down' | 'left' | 'right';

export interface DirectionInput {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export const DIRECTION_DELTA: Record<MoveDirection, { dx: number; dy: number }> = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

/** 合并 WASD 与方向键的按下状态，得到本帧位移方向与朝向。 */
export function resolveDirection(input: DirectionInput): {
  dx: number;
  dy: number;
  facing: MoveDirection | null;
} {
  let dx = 0;
  let dy = 0;
  if (input.left) dx -= 1;
  if (input.right) dx += 1;
  if (input.up) dy -= 1;
  if (input.down) dy += 1;
  let facing: MoveDirection | null = null;
  if (dx !== 0) facing = dx < 0 ? 'left' : 'right';
  else if (dy !== 0) facing = dy < 0 ? 'up' : 'down';
  return { dx, dy, facing };
}

export function facingDelta(facing: string): { dx: number; dy: number } {
  switch (facing) {
    case 'up':
      return { dx: 0, dy: -1 };
    case 'down':
      return { dx: 0, dy: 1 };
    case 'left':
      return { dx: -1, dy: 0 };
    case 'right':
      return { dx: 1, dy: 0 };
    default:
      return { dx: 0, dy: 1 };
  }
}
