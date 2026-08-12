import { distance, type Point } from './landmarks';

type TapState = { history: Array<{ point: Point; time: number }>; lastTap: number; cooldownUntil: number };

export class DoubleTapDetector {
  private states = new Map<string, TapState>();

  update(id: string, point: Point, now: number) {
    const state = this.states.get(id) ?? { history: [], lastTap: 0, cooldownUntil: 0 };
    const previous = state.history[state.history.length - 1];
    state.history.push({ point: { ...point }, time: now });
    state.history = state.history.filter((item) => now - item.time < 300);

    let tap = false;
    if (previous) {
      const dt = now - previous.time;
      const velocity = distance(point, previous.point) / Math.max(dt, 1);
      const prior = state.history[state.history.length - 2];
      const directionChanged = prior ? (point.x - previous.point.x) * (previous.point.x - prior.point.x) + (point.y - previous.point.y) * (previous.point.y - prior.point.y) < 0 : true;
      if (velocity > 0.00062 && directionChanged && dt < 150 && now > state.cooldownUntil) {
        if (state.lastTap && now - state.lastTap >= 150 && now - state.lastTap <= 450) {
          tap = true;
          state.cooldownUntil = now + 680;
          state.lastTap = 0;
        } else {
          state.lastTap = now;
        }
      }
    }
    this.states.set(id, state);
    return tap;
  }

  reset() {
    this.states.clear();
  }
}