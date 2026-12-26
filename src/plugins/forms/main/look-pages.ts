import { createHash } from 'node:crypto';
import type { PagePicture } from '../../../contracts/agent-forms';
import type { Files } from '../../../contracts/files';
import type {
  VisualPicture,
  VisualPictures,
} from '../../../contracts/visual-pictures';
import type { TakePagePictures } from '../../../shared/agent-forms/form-pages';
import {
  FORM_PAGES_FOLDER,
  type SavedFormPages,
} from '../../../shared/agent-forms/form-store';
import { errorText } from '../../../shared/error-text';
import { isJsonObject } from '../../../shared/json';
import {
  type PageBlock,
  pageBlocksIn,
  pageBlocksOf,
} from '../../../shared/page-block';
import { type PageFileDeps, readPageFile } from '../../../shared/page-file';
import { marksWide } from '../../../shared/visual-width-mark';
import {
  combinedRoundError,
  type MainItemKind,
  type PageWidths,
  type Round,
  RoundError,
  type RoundErrorPath,
  roundErrorOf,
} from '../contract';
import {
  lookShortfall,
  markdownImages,
  pageKeyOf,
  pageLabelOf,
} from './images';
import {
  type LookQuestion,
  lookQuestions,
} from './kinds/question/question-look';
import { parseRound } from './round';

export interface LookPagesDeps {
  files: PageFileDeps['files'] & Pick<Files, 'writeBytes'>;
  paths: PageFileDeps['paths'];
  homeDir: string;
  // The saved-form folder; the pictures go in its `FORM_PAGES_FOLDER`.
  dir: string;
  pictures: VisualPictures;
  // The widths the user's form draws a page at.
  widths(): PageWidths;
  kinds(): readonly MainItemKind[];
}

// What one live page adds to its look: the pictures it counts through, and for
// a page that is one side itself, that side's html without its comments.
interface CountedPage {
  pictures: PagePicture[];
  side: { isReference: boolean; html: string } | null;
}

// Counts the live pages of a round's look sign-offs. A page labelled as the
// mock or the render counts through a picture the app takes of it, at the width
// and theme the user's form draws it in, kept beside the form's page copies; a
// named page with no label counts through the images inside it, as an inline one
// does with no entry here, and is drawn too, so one that shows nothing is refused. `take` rejects with a RoundError naming every look
// question a page of cannot be drawn, that shows one page as both sides, or
// that still lacks a side. Args that do not parse take none: the open refuses
// them itself.
export function createLookPages(deps: LookPagesDeps): TakePagePictures {
  const save = async (png: Uint8Array): Promise<string> => {
    const name = createHash('sha256').update(png).digest('hex');
    const path = deps.paths.join(deps.dir, FORM_PAGES_FOLDER, `${name}.png`);
    await deps.files.writeBytes(path, png);
    return path;
  };

  const htmlOf = async (
    block: PageBlock,
    copies: SavedFormPages,
  ): Promise<string> => {
    if (block.path === null) {
      return block.text;
    }
    const read = await readPageFile(deps, copies[block.path] ?? block.path);
    if ('problem' in read) {
      throw new Error(`page ${block.path} cannot be read: ${read.problem}`);
    }
    return read.html;
  };

  // The width a page draws at in a form of `args`.
  const widthIn = async (
    args: unknown,
    copies: SavedFormPages,
  ): Promise<(html: string) => number> => {
    const { reading, readingBesideWide, wide } = deps.widths();
    const pages = await Promise.all(
      pageBlocksOf(args).map((block) => htmlOf(block, copies).catch(() => '')),
    );
    const narrow = pages.some(marksWide) ? readingBesideWide : reading;
    return (html) => (marksWide(html) ? wide : narrow);
  };

  const count = async (
    block: PageBlock,
    copies: SavedFormPages,
    widthOf: (html: string) => number,
  ): Promise<CountedPage> => {
    const html = await htmlOf(block, copies);
    const label = pageLabelOf(html);
    let taken: VisualPicture;
    try {
      taken = await deps.pictures.take(html, widthOf(html));
    } catch (error) {
      const name = label === null ? block.path : `"${label.alt}"`;
      throw new Error(`page ${name ?? 'with no label'} ${errorText(error)}`, {
        cause: error,
      });
    }
    if (label === null) {
      return { pictures: markdownImages(html, deps.homeDir), side: null };
    }
    const { alt, isReference } = label;
    const pictures = [{ path: await save(taken.whole), alt, isReference }];
    for (const [i, part] of taken.parts.entries()) {
      pictures.push({
        path: await save(part),
        alt: `${alt}, part ${i + 1} of ${taken.parts.length}`,
        isReference,
      });
    }
    return { pictures, side: { isReference, html: withoutComments(html) } };
  };

  return {
    needs: (args) =>
      rawLookTexts(args).some((text) => pageBlocksIn(text).length > 0),
    take: async (args, copies) => {
      const kinds = deps.kinds();
      const round = parsedOrNull(kinds, args);
      if (round === null) {
        return {};
      }
      const widthOf = await widthIn(args, copies);
      const counted = new Map<string, Promise<CountedPage>>();
      const problems: RoundError[] = [];
      for (const look of lookQuestions(kinds, round)) {
        const at: RoundErrorPath = {
          at: 'item',
          kind: look.kind.spec.id,
          number: look.index,
        };
        const blocks = textsOf(look).flatMap(pageBlocksIn);
        if (blocks.length === 0) {
          continue;
        }
        const pages: CountedPage[] = [];
        let failed = false;
        for (const block of blocks) {
          const key = pageKeyOf(block);
          const page = counted.get(key) ?? count(block, copies, widthOf);
          counted.set(key, page);
          try {
            pages.push(await page);
          } catch (error) {
            failed = true;
            problems.push(
              new RoundError({
                path: at,
                problem: `${errorText(error)}.`,
                detail:
                  'Fix the page, then send the form again; a form sent before ' +
                  'keeps its pictures, so collect its answers instead.',
              }),
            );
          }
        }
        // A look short of a page is short for that page's reason.
        if (!failed) {
          const pictures = Object.fromEntries(
            blocks.map((block, i) => [pageKeyOf(block), pages[i].pictures]),
          );
          problems.push(...sideProblems(look, pages, pictures, at));
        }
      }
      const refusal = combinedRoundError(problems);
      if (refusal !== null) {
        throw refusal;
      }
      const taken: Record<string, PagePicture[]> = {};
      for (const [key, page] of counted) {
        taken[key] = (await page).pictures;
      }
      return taken;
    },
  };
}

// Why `look`, its pages counted, still shows no mock beside a render.
function sideProblems(
  look: LookQuestion,
  pages: readonly CountedPage[],
  pictures: Readonly<Record<string, readonly PagePicture[]>>,
  at: RoundErrorPath,
): RoundError[] {
  const shown = look.kind.images?.(look.item, null, pictures) ?? [];
  const short = lookShortfall(shown);
  if (short !== null) {
    return [new RoundError({ path: at, ...short })];
  }
  const sides = pages.flatMap(({ side }) => (side === null ? [] : [side]));
  const mocks = new Set(
    sides.filter((side) => side.isReference).map((side) => side.html),
  );
  return sides.some((side) => !side.isReference && mocks.has(side.html))
    ? [
        new RoundError({
          path: at,
          problem: 'shows the same page as its mock and as its render.',
          detail: 'Show what was built as the render.',
        }),
      ]
    : [];
}

function textsOf({ item }: LookQuestion): string[] {
  return [item.summary, item.context];
}

// The summary and context of each question in unparsed `args` with a look.
function rawLookTexts(args: unknown): string[] {
  const questions = isJsonObject(args) ? args.questions : null;
  return (Array.isArray(questions) ? questions : []).flatMap((question) =>
    isJsonObject(question) && question.look !== undefined
      ? [question.summary, question.question, question.context].filter(
          (text) => typeof text === 'string',
        )
      : [],
  );
}

function parsedOrNull(
  kinds: readonly MainItemKind[],
  args: unknown,
): Round | null {
  try {
    return parseRound(kinds, args);
  } catch (error) {
    if (roundErrorOf(error) === null) {
      throw error;
    }
    return null;
  }
}

function withoutComments(html: string): string {
  return html.replaceAll(/<!--[^]*?-->/g, '').replaceAll(/\s+/g, ' ');
}
