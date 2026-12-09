"use client";
/**
 * "AI background" without a green screen: MediaPipe's selfie segmenter finds the people in each camera frame,
 * in the browser (WebAssembly + the iPad GPU). The result is a small person mask that the same WebGL
 * compositor as the green screen (lib/chroma.ts) uses instead of the colour key.
 *
 * The runtime and the model are loaded on first use from public CDNs (≈ 10 MB once, then cached by the browser).
 * Call loadSegmenter() early (when the booth starts) so the first shot never waits for it.
 */
const MP_VERSION = "1.3.0";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

export interface PersonMask { data: Uint8Array; w: number; h: number }

type Segmenter = import("@mediapipe/tasks-vision").ImageSegmenter;
let loading: Promise<Segmenter> | null = null;
let lastTs = 0;

/** The shared segmenter (created once; GPU when available, CPU otherwise). */
export function loadSegmenter(): Promise<Segmenter> {
  loading ??= (async () => {
    const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    // CPU (WebAssembly) on purpose: the GPU delegate opens yet another WebGL context next to the two compositor
    // contexts, and iPadOS then drops contexts (black frames) and stalls on the mask read-back. The small selfie
    // model runs in ~15–30 ms per frame on the CPU, and we only run it ~8–10 times a second.
    return ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
      runningMode: "VIDEO",
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
  })();
  loading.catch(() => { loading = null; }); // a failed load (offline) can be retried later
  return loading;
}

/**
 * Person mask for one frame (255 = person). `prev` smooths it over time so the edge does not flicker
 * in the live preview; pass null for a single still (the capture).
 */
export function segmentFrame(seg: Segmenter, source: HTMLVideoElement | HTMLCanvasElement, prev: PersonMask | null): PersonMask | null {
  const ts = Math.max(performance.now(), lastTs + 1); // VIDEO mode needs strictly increasing timestamps
  lastTs = ts;
  let out: PersonMask | null = null;
  seg.segmentForVideo(source, ts, (res) => {
    const m = res.confidenceMasks?.[0];
    if (!m) return;
    const f = m.getAsFloat32Array();
    const data = new Uint8Array(f.length);
    const blend = prev && prev.data.length === f.length ? prev.data : null;
    for (let i = 0; i < f.length; i++) {
      const v = f[i] * 255;
      data[i] = blend ? (v * 0.6 + blend[i] * 0.4) : v; // light temporal smoothing
    }
    out = { data, w: m.width, h: m.height };
  });
  return out;
}
