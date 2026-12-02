import type { PluginLog } from '../../../contracts/log';
import type { FenceContribution } from '../../../contracts/markdown';
import { callEach } from '../../../shared/call-each';
import { element } from '../../../shared/page/dom';
import { type CompareModel, parseCompare } from './model/compare';
import { EXPLAIN_LANGUAGES, type ExplainLanguage } from './model/formats';
import { type LensModel, parseLens } from './model/lens';
import type { FieldError, ParseResult } from './model/parse-result';
import { parseTour, type TourModel } from './model/tour';
import { parseWalk, type WalkModel } from './model/walk';

// A closed block's body read into its format's model, tagged with its fence
// language.
export type ExplainParsed =
  | { language: 'explain-lens'; model: LensModel }
  | { language: 'explain-compare'; model: CompareModel }
  | { language: 'explain-walk'; model: WalkModel }
  | { language: 'explain-tour'; model: TourModel };

// What a view drew into its host: `redraw` draws it again with the layouts
// last set, `dispose` removes it.
export interface FenceDrawn {
  redraw(): void;
  dispose(): void;
}

// The three things a fence draws into its host: the drawing card while the
// block is open, the source with each error above it, and the format itself.
export interface FenceViews {
  card(host: HTMLElement, language: ExplainLanguage): FenceDrawn;
  error(
    host: HTMLElement,
    language: ExplainLanguage,
    source: string,
    errors: readonly FieldError[],
  ): FenceDrawn;
  format(host: HTMLElement, parsed: ExplainParsed): FenceDrawn;
}

// `contributions` holds one non-live fence per explain language, in
// `EXPLAIN_LANGUAGES` order; each view is a `div.explain-host`. `redraw` draws
// every live view again; `dispose` disposes every live view. A view's second
// `dispose` does nothing, so its markdown owner may still call it.
export interface ExplainFence {
  contributions: readonly FenceContribution[];
  redraw(): void;
  dispose(): void;
}

export function createExplainFence(deps: {
  views: FenceViews;
  log: PluginLog;
}): ExplainFence {
  const { views, log } = deps;
  const live = new Set<FenceDrawn>();

  const mountView = (host: HTMLElement, drawn: FenceDrawn) => {
    live.add(drawn);
    return {
      element: host,
      dispose() {
        if (live.delete(drawn)) {
          drawn.dispose();
        }
      },
    };
  };

  const drawClosed = (
    host: HTMLElement,
    language: ExplainLanguage,
    source: string,
  ): FenceDrawn => {
    const parsed = parseExplain(language, source);
    if (!parsed.ok) {
      log(
        `${language} has ${parsed.errors.length} errors, first at ${parsed.errors[0].path}`,
      );
      return views.error(host, language, source, parsed.errors);
    }
    log(`drew ${language}`);
    return views.format(host, parsed.model);
  };

  const contribution = (language: ExplainLanguage): FenceContribution => ({
    language,
    live: false,
    mount(source, closed) {
      const host = element('div', 'explain-host');
      return mountView(
        host,
        closed
          ? drawClosed(host, language, source)
          : views.card(host, language),
      );
    },
  });

  return {
    contributions: EXPLAIN_LANGUAGES.map(contribution),
    redraw() {
      callEach([...live], (drawn) => drawn.redraw());
    },
    dispose() {
      const drawnViews = [...live];
      live.clear();
      callEach(drawnViews, (drawn) => drawn.dispose());
    },
  };
}

// `source` read by `language`'s parser, its model tagged with the language.
function parseExplain(
  language: ExplainLanguage,
  source: string,
): ParseResult<ExplainParsed> {
  switch (language) {
    case 'explain-lens':
      return tagged(parseLens(source), (model) => ({
        language: 'explain-lens',
        model,
      }));
    case 'explain-compare':
      return tagged(parseCompare(source), (model) => ({
        language: 'explain-compare',
        model,
      }));
    case 'explain-walk':
      return tagged(parseWalk(source), (model) => ({
        language: 'explain-walk',
        model,
      }));
    case 'explain-tour':
      return tagged(parseTour(source), (model) => ({
        language: 'explain-tour',
        model,
      }));
  }
}

function tagged<T>(
  result: ParseResult<T>,
  tag: (model: T) => ExplainParsed,
): ParseResult<ExplainParsed> {
  return result.ok ? { ok: true, model: tag(result.model) } : result;
}
