// Stars: each level starts with the standard train, and every heavier train carried earns one more.
export const BASE_WEIGHT = 98.1;   // kN, a 10 t train
export const STEP = 1.25;          // each step up is 25% heavier

/** Train weight after `steps` increases, kN. */
export const weightAt = (steps: number) => BASE_WEIGHT * STEP ** steps;

export interface Progress { steps: Record<number, number>; stars: Record<number, number> }
export const noProgress = (): Progress => ({ steps: {}, stars: {} });
export const totalStars = (p: Progress) => Object.values(p.stars).reduce((a, b) => a + b, 0);

/** A scene opens once the one before it has been passed at least once. */
export const unlocked = (p: Progress, level: number) => level === 0 || (p.stars[level - 1] ?? 0) > 0;

/** The train got across on this level. True if that earns a new star: one for each mass, once. */
export function award(p: Progress, level: number): boolean {
  const reached = (p.steps[level] ?? 0) + 1;
  if ((p.stars[level] ?? 0) >= reached) return false;
  p.stars[level] = reached;
  return true;
}
