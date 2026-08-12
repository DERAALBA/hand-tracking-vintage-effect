export type Point = { x: number; y: number };
export type HandResult = { landmarks: Point[]; label?: string };

export const THUMB_TIP = 4;
export const INDEX_TIP = 8;

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function extended(landmarks: Point[], tip: number, pip: number, wrist: Point) {
  return distance(landmarks[tip], wrist) > distance(landmarks[pip], wrist) * 1.07;
}

export function isOpenHand(landmarks: Point[]) {
  if (!landmarks?.[0] || !landmarks[INDEX_TIP]) return false;
  const wrist = landmarks[0];
  const extendedCount = [
    extended(landmarks, 8, 6, wrist),
    extended(landmarks, 12, 10, wrist),
    extended(landmarks, 16, 14, wrist),
    extended(landmarks, 20, 18, wrist),
  ].filter(Boolean).length;
  return extendedCount >= 3;
}

export function mirroredPoint(point: Point): Point {
  return { x: 1 - point.x, y: point.y };
}