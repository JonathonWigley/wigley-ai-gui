import { BrowserWindow, type NativeImage } from 'electron';
import type { VisualTheme } from '../../contracts/visual-frames';
import type { VisualPictures } from '../../contracts/visual-pictures';
import { drawnProblem, isOneColour, MAX_WIDTH, partsOf } from './picture-rules';
import { type DrawnSize, settleScript, SIZE_SCRIPT } from './picture-script';

// How long one visual may take to draw. Past it, one whose script never ends
// would hold back every form after it.
const DRAW_LIMIT_MS = 8000;

const SCALE = 2;

// A size that never settles, as one that grows with its window, stops here.
const MAX_RESIZES = 5;

// How often, and how many times, a frame at the new size is looked for.
const FRAME_WAIT_MS = 50;
const FRAME_TRIES = 40;

// The Electron adapter of `VisualPictures`: each visual draws in a hidden window
// of its own, with no preload, off its `wigley-visual:` URL, and the window goes
// with it. `serve` hands a source over and returns that URL; `theme` is the
// page's latest theme, null before it applied one.
export function electronVisualPictures(deps: {
  serve(source: string): string;
  theme(): VisualTheme | null;
}): VisualPictures {
  let last: Promise<unknown> = Promise.resolve();
  const draw = async (source: string, width: number) => {
    const window = new BrowserWindow({
      show: false,
      focusable: false,
      frame: false,
      enableLargerThanScreen: true,
      width: Math.round(width),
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
    const { webContents } = window;
    webContents.setAudioMuted(true);
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    webContents.on('will-frame-navigate', (details) =>
      details.preventDefault(),
    );
    webContents.on('render-process-gone', () =>
      reject(new Error('crashed while it was drawn')),
    );
    try {
      return await Promise.race([drawIn(window, deps, source, width), late]);
    } finally {
      clearTimeout(limit);
      window.destroy();
    }
  };
  return {
    take(source, width) {
      const taken = last.then(() => draw(source, width));
      last = taken.catch(() => undefined);
      return taken;
    },
  };
}

async function drawIn(
  window: BrowserWindow,
  deps: { serve(source: string): string; theme(): VisualTheme | null },
  source: string,
  width: number,
) {
  const { webContents } = window;
  await webContents.loadURL(deps.serve(source));
  let size: DrawnSize = await webContents.executeJavaScript(
    settleScript(deps.theme()),
  );
  const { brokenImages } = size;
  let shown = { width: Math.round(width), height: 1 };
  for (let resizes = 0; resizes < MAX_RESIZES; resizes++) {
    const problem = drawnProblem(size);
    if (problem !== null) {
      throw new Error(problem);
    }
    const next = {
      width: Math.min(Math.max(shown.width, size.width), MAX_WIDTH),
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
  const image = await frameOf(window, shown);
  if (isOneColour(image.toBitmap())) {
    throw new Error('draws nothing: every pixel is one colour');
  }
  return {
    whole: pngOf(image),
    parts: partsOf(shown.height).map(({ y, height }) =>
      pngOf(
        image.crop({
          x: 0,
          y: y * SCALE,
          width: shown.width * SCALE,
          height: height * SCALE,
        }),
      ),
    ),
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
