import type { Point } from './landmarks';

export class SmoothPoint {
  value: Point = { x: 0, y: 0 };
  hasValue = false;

  update(target: Point, amount = 0.28) {
    if (!this.hasValue) {
      this.value = { ...target };
      this.hasValue = true;
      return this.value;
    }
    this.value.x += (target.x - this.value.x) * amount;
    this.value.y += (target.y - this.value.y) * amount;
    return this.value;
  }

  reset() {
    this.hasValue = false;
  }
}