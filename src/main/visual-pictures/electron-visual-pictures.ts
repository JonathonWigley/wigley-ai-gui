import { BrowserWindow, type NativeImage } from 'electron';
import type { Disposable } from '../../contracts/disposable';
import type { VisualTheme } from '../../contracts/visual-frames';
import type { VisualPictures } from '../../contracts/visual-pictures';
import {
  drawnProblem,
  isOneColour,
  partsOf,
  startWidthOf,
} from './picture-rules';
import { type DrawnSize, settleScript, SIZE_SCRIPT } from './picture-script';

// How long one visual may take to draw. Past it, one whose script never ends
// would hold back every form after it.
const DRAW_LIMIT_MS = 8000;

const SCALE = 2;

const CLOSED = 'was not drawn: the app is closing';

// A size that never settles, as one that grows with its window, stops here.
const MAX_RESIZES = 5;

// How often, and how many times, a frame at the new size is looked for.
const FRAME_WAIT_MS = 50;
const FRAME_TRIES = 40;

// The Electron adapter of `VisualPictures`: each visual draws in a hidden window
// of its own, with no preload, off its `wigley-visual:` URL, and the window goes
// with it. `serve` hands a source over and returns that URL; `theme` is the
// page's latest theme, null before it applied one. `dispose`, for when the app's
// own window closes, ends the one being drawn and refuses the rest: a hidden
// window left open would keep the app from quitting.
export function electronVisualPictures(deps: {
  serve(source: string): string;
  theme(): VisualTheme | null;
}): VisualPictures & Disposable {
  let last: Promise<unknown> = Promise.resolve();
  let isDisposed = false;
  let stopDrawing = () => {};
  const draw = async (source: string, width: number) => {
    if (isDisposed) {
      throw new Error(CLOSED);
    }
    const window = new BrowserWindow({
      show: false,
      focusable: false,
      frame: false,
      enableLargerThanScreen: true,
      width: startWidthOf(width),
      height: 1,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        backgroundThrottling: false,
        offscreen: { deviceScaleFactor: SCALE },
      },
    });
    const { promise: late, reject } = Promise.withResolvers<never>();
    const limit = setTimeout(
      () => reject(new Error(`was not drawn in ${DRAW_LIMIT_MS / 1000} s`)),
      DRAW_LIMIT_MS,
    );
    stopDrawing = () => reject(new Error(CLOSED));
    const { webContents } = window;
    webContents.setAudioMuted(true);
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    webContents.on('will-frame-navigate', (details) =>
      details.preventDefault(),
    );
    webContents.on('render-process-gone', () =>
      reject(new Error('crashed while it was drawn')),
    );
    let drawn: Drawn;
    try {
      drawn = await Promise.race([drawIn(window, deps, source, width), late]);
    } finally {
      clearTimeout(limit);
      window.destroy();
    }
    return picturesOf(drawn);
  };
  return {
    take(source, width) {
      const taken = last.then(() => draw(source, width));
      last = taken.catch(() => undefined);
      return taken;
    },
    dispose() {
      isDisposed = true;
      stopDrawing();
    },
  };
}

// A visual's frame, `size` in CSS pixels.
interface Drawn {
  image: NativeImage;
  size: { width: number; height: number };
}

async function drawIn(
  window: BrowserWindow,
  deps: { serve(source: string): string; theme(): VisualTheme | null },
  source: string,
  width: number,
): Promise<Drawn> {
  const { webContents } = window;
  await webContents.loadURL(deps.serve(source));
  let size: DrawnSize = await webContents.executeJavaScript(
    settleScript(deps.theme()),
  );
  const { brokenImages } = size;
  let shown = { width: startWidthOf(width), height: 1 };
  for (let resizes = 0; resizes < MAX_RESIZES; resizes++) {
    const problem = drawnProblem(size);
    if (problem !== null) {
      throw new Error(problem);
    }
    const next = {
      width: Math.max(shown.width, size.width),
      height: size.height,
    };
    if (next.width === shown.width && next.height === shown.height) {
      break;
    }
    shown = next;
    window.setContentSize(shown.width, shown.height);
    size = {
      ...(await webContents.executeJavaScript(SIZE_SCRIPT)),
      brokenImages,
    };
  }
  return { image: await frameOf(window, shown), size: shown };
}

// Each encode holds the main process, so the app's other work goes between.
const otherWork = () => new Promise((resolve) => setImmediate(resolve));

async function picturesOf({ image, size }: Drawn) {
  if (isOneColour(image.toBitmap())) {
    throw new Error('draws nothing: every pixel is one colour');
  }
  const parts: Uint8Array[] = [];
  for (const { y, height } of partsOf(size.height)) {
    await otherWork();
    parts.push(
      pngOf(
        image.crop({
          x: 0,
          y: y * SCALE,
          width: size.width * SCALE,
          height: height * SCALE,
        }),
      ),
    );
  }
  await otherWork();
  return {
    whole: pngOf(parts.length > 0 ? image.resize({ ...size }) : image),
    parts,
  };
}

// The window's frame once it is drawn at `shown`: a resize paints a little
// after it lays out.
async function frameOf(
  window: BrowserWindow,
  shown: { width: number; height: number },
): Promise<NativeImage> {
  const { webContents } = window;
  for (let tries = 0; tries < FRAME_TRIES; tries++) {
    webContents.invalidate();
    await new Promise((resolve) => setTimeout(resolve, FRAME_WAIT_MS));
    const image = await webContents.capturePage();
    const { width, height } = image.getSize();
    if (width === shown.width * SCALE && height === shown.height * SCALE) {
      return image;
    }
  }
  throw new Error('was not drawn at its full size');
}

function pngOf(image: NativeImage): Uint8Array {
  return new Uint8Array(image.toPNG());
}
