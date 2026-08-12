import { useEffect, useRef } from 'react';
import { EFFECT_PRESETS } from '../effects/effectPresets';
import { DoubleTapDetector } from '../handTracking/gestureDetection';
import { createHandTracker } from '../handTracking/MediaPipeHands';
import { INDEX_TIP, isOpenHand, mirroredPoint, THUMB_TIP, type HandResult, type Point } from '../handTracking/landmarks';
import { SmoothPoint } from '../handTracking/smoothing';
import { WebGLRenderer } from '../rendering/WebGLRenderer';

type CameraProps = { onError: (message: string) => void };
type PointSet = { points: Point[]; open: boolean; gesturePoints: Point[] };
type ContourHand = { landmarks: Point[]; alpha: number };

const DEBUG = false;

const FINGER_PATHS = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];

function cross(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function signedArea(points: Point[]) {
  return points.reduce((area, point, index) => {
    const next = points[(index + 1) % points.length];
    return area + point.x * next.y - next.x * point.y;
  }, 0) / 2;
}

function centroid(points: Point[]): Point {
  return points.reduce((center, point) => ({
    x: center.x + point.x / points.length,
    y: center.y + point.y / points.length,
  }), { x: 0, y: 0 });
}

function angleOrder(points: Point[]) {
  const center = centroid(points);
  const ordered = [...points].sort((a, b) => (
    Math.atan2(a.y - center.y, a.x - center.x)
    - Math.atan2(b.y - center.y, b.x - center.x)
  ));
  return signedArea(ordered) < 0 ? ordered.reverse() : ordered;
}

function convexHull(points: Point[]) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length <= 1) return sorted;
  const lower: Point[] = [];
  sorted.forEach((point) => {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  });
  const upper: Point[] = [];
  [...sorted].reverse().forEach((point) => {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  });
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function onSegment(a: Point, b: Point, point: Point) {
  return Math.min(a.x, b.x) - 0.0001 <= point.x
    && point.x <= Math.max(a.x, b.x) + 0.0001
    && Math.min(a.y, b.y) - 0.0001 <= point.y
    && point.y <= Math.max(a.y, b.y) + 0.0001;
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point) {
  const abC = cross(a, b, c);
  const abD = cross(a, b, d);
  const cdA = cross(c, d, a);
  const cdB = cross(c, d, b);
  if (((abC > 0 && abD < 0) || (abC < 0 && abD > 0))
    && ((cdA > 0 && cdB < 0) || (cdA < 0 && cdB > 0))) return true;
  return (Math.abs(abC) < 0.0001 && onSegment(a, b, c))
    || (Math.abs(abD) < 0.0001 && onSegment(a, b, d))
    || (Math.abs(cdA) < 0.0001 && onSegment(c, d, a))
    || (Math.abs(cdB) < 0.0001 && onSegment(c, d, b));
}

function isValidPolygon(points: Point[]) {
  if (points.length !== 4 || Math.abs(signedArea(points)) < 0.0001) return false;
  for (let first = 0; first < points.length; first += 1) {
    for (let second = first + 1; second < points.length; second += 1) {
      if (second === first + 1 || (first === 0 && second === points.length - 1)) continue;
      if (segmentsIntersect(
        points[first],
        points[(first + 1) % points.length],
        points[second],
        points[(second + 1) % points.length],
      )) return false;
    }
  }
  return true;
}

function distanceSquared(a: Point, b: Point) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

function stablePolygonOrder(points: Point[], previous: Point[]) {
  const hull = convexHull(points);
  const base = angleOrder(hull.length === 4 ? hull : points);
  if (!isValidPolygon(base)) return previous.length === 4 ? previous : [];
  if (previous.length !== 4) return base;
  let best = base;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let offset = 0; offset < base.length; offset += 1) {
    const candidate = base.map((_, index) => base[(index + offset) % base.length]);
    const cost = candidate.reduce((sum, point, index) => sum + distanceSquared(point, previous[index]), 0);
    if (cost < bestCost) {
      best = candidate;
      bestCost = cost;
    }
  }
  return best;
}

function orderedPoints(hands: HandResult[], previous: Point[]): PointSet {
  if (hands.length < 2) return { points: [], open: false, gesturePoints: [] };
  const prepared = hands.map((hand) => ({
    ...hand,
    landmarks: hand.landmarks.map(mirroredPoint),
    screenX: 1 - (hand.landmarks[0]?.x ?? .5),
  })).sort((a, b) => a.screenX - b.screenX);
  const left = prepared[0];
  const right = prepared[1];
  if (!left || !right || !isOpenHand(left.landmarks) || !isOpenHand(right.landmarks)) {
    return { points: [], open: false, gesturePoints: [] };
  }
  const gesturePoints = [left.landmarks[INDEX_TIP], right.landmarks[INDEX_TIP]];
  const framePoints = [
    left.landmarks[THUMB_TIP],
    left.landmarks[INDEX_TIP],
    right.landmarks[INDEX_TIP],
    right.landmarks[THUMB_TIP],
  ];
  const points = stablePolygonOrder(framePoints, previous);
  return {
    open: points.length === 4,
    points,
    gesturePoints,
  };
}

function drawSegmentedPath(
  ctx: CanvasRenderingContext2D,
  path: number[],
  landmarks: Point[],
  width: number,
  height: number,
) {
  for (let index = 0; index < path.length - 1; index += 1) {
    const start = landmarks[path[index]];
    const end = landmarks[path[index + 1]];
    const drawPiece = (from: number, to: number) => {
      const x1 = (start.x + (end.x - start.x) * from) * width;
      const y1 = (start.y + (end.y - start.y) * from) * height;
      const x2 = (start.x + (end.x - start.x) * to) * width;
      const y2 = (start.y + (end.y - start.y) * to) * height;
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    };
    drawPiece(.05, .43);
    drawPiece(.57, .95);
  }
}

function pointAlongPath(path: number[], landmarks: Point[], progress: number): Point {
  let totalLength = 0;
  for (let index = 0; index < path.length - 1; index += 1) {
    totalLength += Math.hypot(
      landmarks[path[index + 1]].x - landmarks[path[index]].x,
      landmarks[path[index + 1]].y - landmarks[path[index]].y,
    );
  }
  let distance = totalLength * progress;
  for (let index = 0; index < path.length - 1; index += 1) {
    const start = landmarks[path[index]];
    const end = landmarks[path[index + 1]];
    const segmentLength = Math.hypot(end.x - start.x, end.y - start.y);
    if (distance <= segmentLength) {
      const amount = segmentLength ? distance / segmentLength : 0;
      return {
        x: start.x + (end.x - start.x) * amount,
        y: start.y + (end.y - start.y) * amount,
      };
    }
    distance -= segmentLength;
  }
  return landmarks[path[path.length - 1]];
}

function drawDigitalTick(ctx: CanvasRenderingContext2D, point: Point, before: Point, after: Point, width: number, height: number) {
  const dx = after.x - before.x;
  const dy = after.y - before.y;
  const length = Math.hypot(dx, dy) || 1;
  const tickX = -dy / length * 2.2;
  const tickY = dx / length * 2.2;
  const x = point.x * width;
  const y = point.y * height;
  ctx.moveTo(x - tickX, y - tickY);
  ctx.lineTo(x + tickX, y + tickY);
}

function drawFrame(canvas: HTMLCanvasElement, points: Point[], alpha: number, contours: ContourHand[] = [], time = 0) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
    canvas.width = Math.floor(width * dpr); canvas.height = Math.floor(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (points.length === 4 && alpha >= .01) {
    ctx.save();
    ctx.globalAlpha = alpha * .55;
    ctx.beginPath();
    points.forEach((point, index) => {
      const x = point.x * width; const y = point.y * height;
      if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.shadowBlur = 12;
    ctx.shadowColor = 'rgba(63, 224, 242, .45)';
    ctx.strokeStyle = 'rgba(115, 231, 237, .55)';
    ctx.lineWidth = .8;
    ctx.stroke();
    ctx.globalAlpha = alpha * .22;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(227, 77, 111, .7)';
    ctx.lineWidth = .5;
    ctx.setLineDash([2, 7]);
    ctx.stroke();
    ctx.restore();
  }

  contours.forEach(({ landmarks, alpha: contourAlpha }, handIndex) => {
    if (landmarks.length < 21 || contourAlpha < .01) return;
    const pulse = (Math.sin(time * .0012 + handIndex * 1.7) + 1) * .5;
    const scanProgress = (time * .00008 + handIndex * .21) % 1;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = .8;
    ctx.shadowBlur = 0;

    // Low-opacity color fringes make the trace feel projected rather than
    // like a conventional skeleton overlay.
    ctx.globalAlpha = contourAlpha * .07;
    ctx.strokeStyle = 'rgba(74, 125, 255, .9)';
    ctx.translate(-.8, 0);
    FINGER_PATHS.forEach((path) => {
      ctx.beginPath();
      drawSegmentedPath(ctx, path, landmarks, width, height);
      ctx.stroke();
    });
    ctx.translate(1.6, 0);
    ctx.strokeStyle = 'rgba(255, 71, 111, .72)';
    FINGER_PATHS.forEach((path) => {
      ctx.beginPath();
      drawSegmentedPath(ctx, path, landmarks, width, height);
      ctx.stroke();
    });
    ctx.translate(-.8, 0);

    ctx.globalAlpha = contourAlpha * (.22 + pulse * .08);
    ctx.shadowBlur = 5;
    ctx.shadowColor = 'rgba(65, 218, 242, .3)';
    ctx.strokeStyle = 'rgba(153, 237, 246, .92)';
    FINGER_PATHS.forEach((path) => {
      ctx.beginPath();
      drawSegmentedPath(ctx, path, landmarks, width, height);
      ctx.stroke();
    });

    // A faint wrist-to-knuckle trace grounds the finger scan without turning
    // it into a full hand skeleton.
    ctx.globalAlpha = contourAlpha * .075;
    ctx.shadowBlur = 2;
    ctx.strokeStyle = 'rgba(87, 166, 255, .8)';
    ctx.beginPath();
    drawSegmentedPath(ctx, [0, 5, 9, 13, 17], landmarks, width, height);
    ctx.stroke();

    // Small scan ticks sit at selected joints, not every landmark.
    ctx.globalAlpha = contourAlpha * .16;
    ctx.shadowBlur = 2;
    ctx.strokeStyle = 'rgba(127, 220, 255, .8)';
    FINGER_PATHS.forEach((path) => {
      for (let index = 1; index < path.length - 1; index += 2) {
        ctx.beginPath();
        drawDigitalTick(
          ctx,
          landmarks[path[index]],
          landmarks[path[index - 1]],
          landmarks[path[index + 1]],
          width,
          height,
        );
        ctx.stroke();
      }
    });

    // Only the five fingertips receive nodes; the joints stay line-only.
    ctx.shadowBlur = 7;
    ctx.shadowColor = 'rgba(68, 219, 242, .45)';
    [4, 8, 12, 16, 20].forEach((tipIndex, index) => {
      const point = landmarks[tipIndex];
      const radius = 1.05 + ((Math.sin(time * .001 + index * .9 + handIndex) + 1) * .22);
      ctx.globalAlpha = contourAlpha * (.24 + pulse * .08);
      ctx.fillStyle = 'rgba(182, 247, 250, .92)';
      ctx.beginPath();
      ctx.arc(point.x * width, point.y * height, radius, 0, Math.PI * 2);
      ctx.fill();
    });

    // A quiet traveling pulse suggests the hand is actively being scanned.
    ctx.globalAlpha = contourAlpha * (.32 + pulse * .12);
    ctx.fillStyle = 'rgba(219, 253, 255, .95)';
    FINGER_PATHS.forEach((path, pathIndex) => {
      const point = pointAlongPath(path, landmarks, (scanProgress + pathIndex * .13) % 1);
      ctx.beginPath();
      ctx.arc(point.x * width, point.y * height, 1.15, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  });
}

function drawFallback(canvas: HTMLCanvasElement, video: HTMLVideoElement, points: Point[], alpha: number, time: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx || points.length !== 4 || !video.videoWidth) return;
  const width = canvas.clientWidth; const height = canvas.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
    canvas.width = Math.floor(width * dpr); canvas.height = Math.floor(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(p.x * width, p.y * height) : ctx.moveTo(p.x * width, p.y * height));
  ctx.closePath(); ctx.clip();
  const shift = Math.sin(time / 350) * 8;
  ctx.scale(-1, 1);
  ctx.translate(-width, 0);
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = alpha * .28;
  ctx.drawImage(video, -shift, 0, width, height);
  ctx.globalAlpha = alpha * .82;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(video, 0, 0, width, height);
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = alpha * .2;
  ctx.drawImage(video, shift, 0, width, height);
  ctx.restore();
}

export function Camera({ onError }: CameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const effectCanvasRef = useRef<HTMLCanvasElement>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement>(null);
  const pointsRef = useRef<Point[]>([]);
  const contourRef = useRef<ContourHand[]>([
    { landmarks: [], alpha: 0 },
    { landmarks: [], alpha: 0 },
  ]);
  const contourTargetAlphaRef = useRef([0, 0]);
  const contourSmoothRef = useRef([
    Array.from({ length: 21 }, () => new SmoothPoint()),
    Array.from({ length: 21 }, () => new SmoothPoint()),
  ]);
  const smoothRef = useRef([new SmoothPoint(), new SmoothPoint(), new SmoothPoint(), new SmoothPoint()]);
  const polygonRef = useRef<Point[]>([]);
  const alphaRef = useRef(0);
  const targetAlphaRef = useRef(0);
  const effectIndexRef = useRef(0);
  const transitionRef = useRef(0);
  const transitionStartedRef = useRef(0);
  const detectorRef = useRef(new DoubleTapDetector());
  const rendererRef = useRef<WebGLRenderer | null>(null);
  const fallbackRef = useRef(false);

  useEffect(() => {
    let disposed = false;
    let stream: MediaStream | null = null;
    let tracker: Awaited<ReturnType<typeof createHandTracker>> | null = null;
    let animation = 0;
    let tracking = 0;

    const processHands = async () => {
      const video = videoRef.current;
      if (!video || disposed) return;
      if (video.readyState >= 2 && tracker) {
        try { await tracker.send({ image: video }); } catch (error) { console.warn('Hand tracking frame skipped', error); }
      }
      tracking = window.setTimeout(() => void processHands(), 38);
    };

    const onHands = (hands: HandResult[]) => {
      const prepared = hands.map((hand) => ({
        landmarks: hand.landmarks.map(mirroredPoint),
        screenX: 1 - (hand.landmarks[0]?.x ?? .5),
      })).sort((a, b) => a.screenX - b.screenX);

      contourTargetAlphaRef.current = [0, 0];
      prepared.slice(0, 2).forEach((hand, handIndex) => {
        const smoothed = hand.landmarks.map((point, landmarkIndex) => (
          contourSmoothRef.current[handIndex][landmarkIndex].update(point)
        ));
        contourRef.current[handIndex].landmarks = smoothed.map((point) => ({ ...point }));
        contourTargetAlphaRef.current[handIndex] = isOpenHand(hand.landmarks) ? 1 : 0;
      });

      const set = orderedPoints(hands, polygonRef.current);
      if (!set.open) {
        targetAlphaRef.current = 0;
        pointsRef.current = [];
        return;
      }
      pointsRef.current = set.points.map((point, index) => ({ ...smoothRef.current[index].update(point) }));
      polygonRef.current = pointsRef.current.map((point) => ({ ...point }));
      targetAlphaRef.current = 1;
      const now = performance.now();
      const indexPoints = set.gesturePoints;
      indexPoints.forEach((point, index) => {
        if (detectorRef.current.update(String(index), point, now)) {
          effectIndexRef.current = (effectIndexRef.current + 1) % EFFECT_PRESETS.length;
          transitionStartedRef.current = now;
        }
      });
    };

    const render = (time: number) => {
      if (disposed) return;
      const effectCanvas = effectCanvasRef.current;
      const frameCanvas = frameCanvasRef.current;
      const video = videoRef.current;
      if (effectCanvas && frameCanvas && video) {
        alphaRef.current += (targetAlphaRef.current - alphaRef.current) * (targetAlphaRef.current ? .14 : .2);
        const transitionAge = time - transitionStartedRef.current;
        transitionRef.current = transitionStartedRef.current ? Math.max(0, 1 - transitionAge / 260) : 0;
        const points = pointsRef.current;
        const preset = EFFECT_PRESETS[effectIndexRef.current];
        if (rendererRef.current && !fallbackRef.current) rendererRef.current.render(video, points, preset, alphaRef.current, time, transitionRef.current);
        else drawFallback(effectCanvas, video, points, alphaRef.current, time);
        contourRef.current.forEach((contour, index) => {
          contour.alpha += (contourTargetAlphaRef.current[index] - contour.alpha) * (
            contourTargetAlphaRef.current[index] ? .16 : .2
          );
        });
        drawFrame(frameCanvas, points, alphaRef.current, contourRef.current, time);
      }
      animation = requestAnimationFrame(render);
    };

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is not available here. Open this experience over HTTPS.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (disposed) return;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        try {
          rendererRef.current = new WebGLRenderer(effectCanvasRef.current!);
          rendererRef.current.resize();
        } catch {
          fallbackRef.current = true;
        }
        tracker = await createHandTracker(onHands);
        if (disposed) return;
        void processHands();
        animation = requestAnimationFrame(render);
      } catch (error) {
        if (!disposed) onError(error instanceof Error ? error.message : 'Camera access was not granted.');
      }
    };
    void start();
    const resize = () => rendererRef.current?.resize();
    window.addEventListener('resize', resize);
    return () => {
      disposed = true;
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(animation); window.clearTimeout(tracking);
      tracker?.close?.(); stream?.getTracks().forEach((track) => track.stop());
      detectorRef.current.reset();
    };
  }, [onError]);

  return (
    <main className="camera-stage" aria-label="Live camera">
      <video ref={videoRef} autoPlay playsInline muted />
      <canvas ref={effectCanvasRef} aria-hidden="true" />
      <canvas ref={frameCanvasRef} aria-hidden="true" />
      {DEBUG ? <div /> : null}
    </main>
  );
}