import type { HandResult } from './landmarks';

type HandsInstance = {
  setOptions: (options: Record<string, unknown>) => void;
  onResults: (callback: (results: { multiHandLandmarks?: Array<Array<{ x: number; y: number; z?: number }>>; multiHandedness?: Array<{ label: string }> }) => void) => void;
  send: (payload: { image: HTMLVideoElement }) => Promise<void>;
  close?: () => void;
};

declare global {
  interface Window {
    Hands?: new (config: { locateFile: (file: string) => string }) => HandsInstance;
  }
}

let scriptPromise: Promise<void> | null = null;

function loadScript() {
  if (window.Hands) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@mediapipe/hands/hands.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Hand tracking could not be loaded.'));
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

export async function createHandTracker(onResults: (hands: HandResult[]) => void) {
  await loadScript();
  if (!window.Hands) throw new Error('Hand tracking is unavailable in this browser.');
  const hands = new window.Hands({ locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}` });
  hands.setOptions({ maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.63, minTrackingConfidence: 0.58 });
  hands.onResults((results) => {
    const output = (results.multiHandLandmarks ?? []).map((landmarks, index) => ({
      landmarks: landmarks.map(({ x, y }) => ({ x, y })),
      label: results.multiHandedness?.[index]?.label,
    }));
    onResults(output);
  });
  return hands;
}