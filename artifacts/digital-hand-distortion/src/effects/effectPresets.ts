export type EffectPreset = {
  name: string;
  wave: number;
  noise: number;
  chroma: number;
  tear: number;
  radial: number;
  pixel: number;
  speed: number;
};

export const EFFECT_PRESETS: EffectPreset[] = [
  { name: 'RGB SPLIT', wave: .006, noise: .007, chroma: .012, tear: .008, radial: .01, pixel: 0, speed: 1 },
  { name: 'LIQUID GLASS', wave: .018, noise: .025, chroma: .004, tear: .003, radial: .035, pixel: 0, speed: .65 },
  { name: 'CHROMATIC ABERRATION', wave: .005, noise: .004, chroma: .035, tear: .005, radial: .01, pixel: 0, speed: 1.1 },
  { name: 'DIGITAL GLITCH', wave: .008, noise: .012, chroma: .018, tear: .055, radial: .006, pixel: 0, speed: 1.8 },
  { name: 'VHS DISTORTION', wave: .014, noise: .009, chroma: .02, tear: .028, radial: .004, pixel: 0, speed: .44 },
  { name: 'WAVE DISTORTION', wave: .041, noise: .008, chroma: .006, tear: .004, radial: .008, pixel: 0, speed: .72 },
  { name: 'PIXEL DISPLACEMENT', wave: .007, noise: .016, chroma: .01, tear: .018, radial: .005, pixel: .034, speed: 1.35 },
  { name: 'RGB LIQUID', wave: .027, noise: .022, chroma: .025, tear: .01, radial: .025, pixel: .012, speed: .8 },
  { name: 'HEAVY CHROMATIC', wave: .01, noise: .011, chroma: .06, tear: .012, radial: .012, pixel: .004, speed: 1.25 },
  { name: 'DIGITAL LENS MIX', wave: .023, noise: .018, chroma: .022, tear: .032, radial: .055, pixel: .008, speed: 1.05 },
];