import { useEffect, useRef } from 'react';
import { EFFECT_PRESETS } from '../effects/effectPresets';
import { DoubleTapDetector } from '../handTracking/gestureDetection';
import { createHandTracker } from '../handTracking/MediaPipeHands';
import { INDEX_TIP, isOpenHand, mirroredPoint, THUMB_TIP, type HandResult, type Point } from '../handTracking/landmarks';
import { SmoothPoint } from '../handTracking/smoothing';
import { WebGLRenderer } from '../rendering/WebGLRenderer';

type CameraProps = { onError: (message: string) => void };
type PointSet = { points: Point[]; open: boolean };
type ContourHand = { landmarks: Point[]; alpha: number };

const DEBUG = false;

function orderedPoints(hands: HandResult[]): PointSet {
  if (hands.length < 2) return { points: [], open: false };
  const prepared = hands.map((hand) => ({
    ...hand,
    landmarks: hand.landmarks.map(mirroredPoint),
    screenX: 1 - (hand.landmarks[0]?.x ?? .5),
  })).sort((a, b) => a.screenX - b.screenX);
  const left = prepared[0];
  const right = prepared[1];
  if (!left || !right || !isOpenHand(left.landmarks) || !isOpenHand(right.landmarks)) return { points: [], open: false };
  return {
    open: true,
    points: [
      left.landmarks[THUMB_TIP],
      left.landmarks[INDEX_TIP],
      right.landmarks[INDEX_TIP],
      right.landmarks[THUMB_TIP],
    ],
  };
}

function drawFrame(canvas: HTMLCanvasElement, points: Point[], alpha: number, contours: ContourHand[] = []) {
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

  const paths = [
    [1, 2, 3, 4],
    [5, 6, 7, 8],
    [9, 10, 11, 12],
    [13, 14, 15, 16],
    [17, 18, 19, 20],
  ];
  contours.forEach(({ landmarks, alpha: contourAlpha }) => {
    if (landmarks.length < 21 || contourAlpha < .01) return;
    ctx.save();
    ctx.globalAlpha = contourAlpha * .24;
    ctx.lineWidth = .75;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowBlur = 4;
    ctx.shadowColor = 'rgba(70, 218, 242, .28)';
    ctx.strokeStyle = 'rgba(165, 236, 244, .9)';
    paths.forEach((path) => {
      ctx.beginPath();
      path.forEach((landmarkIndex, index) => {
        const point = landmarks[landmarkIndex];
        const x = point.x * width;
        const y = point.y * height;
        if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });
    ctx.globalAlpha = contourAlpha * .075;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(67, 142, 255, .8)';
    ctx.translate(-.8, 0);
    paths.forEach((path) => {
      ctx.beginPath();
      path.forEach((landmarkIndex, index) => {
        const point = landmarks[landmarkIndex];
        const x = point.x * width;
        const y = point.y * height;
        if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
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

      const set = orderedPoints(hands);
      if (!set.open) {
        targetAlphaRef.current = 0;
        pointsRef.current = [];
        return;
      }
      pointsRef.current = set.points.map((point, index) => ({ ...smoothRef.current[index].update(point) }));
      targetAlphaRef.current = 1;
      const now = performance.now();
      const indexPoints = [set.points[1], set.points[2]];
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
        drawFrame(frameCanvas, points, alphaRef.current, contourRef.current);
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