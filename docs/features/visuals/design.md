# Visuals

**Contents**

- **Intent** — what a visual is and what a good one does.
- **Flow** — from an agent's html block to a live frame.
- **Decisions** — each settled choice and its reason.
- **Rejected** — approaches tried on paper and why they lost.

## Intent

A **visual** is a live HTML document an agent writes into its reply as an ```` ```html ```` code block: a UI
mockup, a systems flowchart, any picture that explains better than prose. The app draws it in place, sandboxed and
offline, styled by the user's theme. A good visual reads as part of the conversation: it loads once, sizes itself to
its content, and never reaches the app, the user's files or the network.

The word is the user's. It shares a name with vim's visual mode; that mode lives only inside text boxes, so the
context always tells them apart.

## Flow

```
agent reply ── ```html … ``` ──► markdown adapter (MarkdownRenderer)
                                   emits a placeholder for every fence with a registered contribution
                                          │
                                          ▼
                                 markdown mount (core page)
                                   innerHTML, then hydrates each placeholder through its fence contribution;
                                   reuses a mounted view when a later draw holds the same language, closed flag and source
                                          │
                       visual plugin's html fence contribution
                         open block  → "drawing visual…" card
                         closed block→ visual frames service.open(source)
                         closed block naming a page file
                                     → the card, while main reads the file (readPage) → open(the page)
                                          │
                                          ▼
                     core page: visual frames ── Bridge.serveVisual(source) ──► core main: wigley-visual scheme
                       <iframe sandbox="allow-scripts"                         keeps the source in memory by hash,
                               src="wigley-visual://…/<hash>">                 serves it with a bootstrap script and
                       posts the theme in, takes height and Esc out            a no-network CSP header
```

Agents learn about visuals from a session note: the visual plugin contributes it through chat's `addInstructions`,
chat passes it to the harness on every start, and the Claude Code adapter appends it to the system prompt. The note
points at the `auri:visuals` skill (`agent-plugin/skills/visuals/SKILL.md`), which holds the how-to.

## Decisions

- **An html code block, not a tool.** A fence works with any agent harness and reads as code in a terminal. A tool
  would tie visuals to an MCP server every harness must load.
- **Scripts run; the network does not.** The frame's sandbox has `allow-scripts` and no `allow-same-origin`, so it
  has an opaque origin: no Bridge, no parent DOM. Its CSP allows inline script, inline style, `data:` images and fonts
  and images on its own scheme (Local images, below) and nothing else, and main refuses any frame navigation off the
  scheme, since CSP does not cover navigation. WebRTC is the one route CSP and the sandbox leave open; it stays open
  because a frame holds nothing but its own source, local images its scripts cannot read, and whether a guessed
  image path exists (below).
- **A page from a file, by its full path.** An agent had to type a whole page out to show it, and a form with pages
  passed 110,000 characters on its way to a reviewing manager. So a closed html block whose only line is the full path
  (`~` included) of an `.html` or `.htm` file draws that file's page, exactly as if the block held it.
  `pagePathOf` in `src/shared/page-block.ts` reads the block. The path sits in the body, not on the fence's opening
  line, so it shows where nothing draws the block and the markdown adapter needs no change.
  - **Main reads the file.** The window asks over the visual plugin's channel (`readPage`), since it may not share a
    computer with the files. `readPageFile` in `src/shared/page-file.ts` is the one place the app opens a page file.
  - **Any html file, and nothing else.** The path is text an agent or a doc's writer chose, so a block can put any
    html file on the user's screen, as an image path can. The page runs in the same frame, with the same rights: it
    reads no other file. Only a file whose real path, its links followed, ends in `.html` or `.htm` is read, up to
    5 MB, so a link cannot pass off a key file as a page. A network path (`//server/…`) is no page path, since
    opening one on Windows signs in to that server.
  - **Steady while it shows.** Each mount reads the file once, so a page stays as drawn while its file changes and is
    the file as it then is at the next draw, as images are.
  - **A form keeps its own copy.** As a form is sent, before it opens or is held, `createFormPages` in
    `src/shared/agent-forms/form-pages.ts` copies each page it names into the `pages` folder of its saved forms, named
    by content, and the window's form names the copy. The saved args, the payloads and a manager's hand-off keep the
    path as sent, and the saved form's `pages` maps it to the copy: managers read the saved file, so it holds no page.
    The copies count in the form's fingerprint, so a send after the page changed is a new form. A page that cannot be
    shown, or takes over 10 seconds to read, sends the call back, naming the file, so the user never opens a form with
    a hole in it and one stuck file never holds back the session's later forms. A reviewing manager's
    change may name no page file the form does not already hold.
  - **A page counts in a look sign-off.** A sign-off needs a mock and a render, and either may be a live page, inline or
    by path. The page says which it is in a comment, `<!-- Mock … -->`, `<!-- Reference … -->` or `<!-- Render … -->`
    (`pageLabelOf` in `src/plugins/forms/main/images.ts`). A page with no such comment, or one holding a reference
    image, counts through the images inside it. `createLookPages` in `src/plugins/forms/main/look-pages.ts` runs as the
    form is sent, on the form's own page copies.
  - **The look critic judges a picture of the page.** The critic opens files, not frames, so the app draws each
    labelled page in a hidden window (`src/main/visual-pictures/`) and saves the picture beside the form's page copies,
    with a page taller than 1,000 pixels also cut into parts a model can read. The page runs under the frame's own
    rights (its sandbox, and a header denying the camera, the microphone and the like), in the user's theme and at the
    width their form draws it, up to 4,000 pixels, which the forms window measures and reports
    (`src/plugins/forms/page/page-widths.ts`). The camera waits for fonts and images. The saved form's `page_pictures`
    and the manager's `Images:` lines name the pictures, so the critic compares them after the worker's file is gone.
  - **A page that shows nothing never counts.** A blank page, a broken image, a page too large to draw, and one
    page sent as both sides each send the call back, naming the page. A page with no label is held to it too. A picture
    holds only what a page shows on opening, so another state to judge is a page of its own.
  - **A file that cannot be shown leaves one line.** The layout's `error` part names the file and the reason, never an
    empty frame.
- **Local images, by absolute path.** Agents show renders and screenshots they wrote to disk, and a `data:` URI
  meant transcribing the file's base64 into the reply by hand: 16k characters for a few renders, which came out
  corrupt and drew black squares. So the visual scheme also serves a local image by its absolute path:
  `wigley-visual://visual/Users/me/a.png` (a drive path as `/C:/me/a.png`), read from disk on each request.
  `localMediaPathOf` in `src/shared/visual-url.ts` reads the path back and serves only image types (png, jpg, jpeg,
  gif, webp, svg) and video types (mp4, webm); a hash path stays a visual's document. Inside a visual,
  `<img src="/Users/me/a.png">` or `<video src="/Users/me/a.mp4">` resolves to that URL against the document's own,
  so the agent writes the bare path. In markdown, `![alt](/Users/me/a.png)` draws an `img.md-picture` on the same
  URL (`localMediaOf`, which also says whether the file is an image or a video), handed to the markdown adapter by the
  composition root, so chat, forms, the primer and the docs browser show images with no change of their own. A picture
  shows whole within the column, at most a phone render's height; in a form, the only picture in its paragraph takes
  the card's width, however tall that makes it; pictures side by side or in a table keep the cap. A link around
  a picture is drawn around its text, or as its address after the picture when it has no text: the user clicks a
  picture to look closer, and a link shows as a link, so nobody lands on a website by surprise. In chat, forms and the
  primer, a relative image and a link to a local file stay their markdown source, since `block` has no
  folder to resolve a relative path against and a link's path is worth keeping. The answer carries no CORS header,
  so a frame's canvas taints on such an image and its scripts cannot read the pixels. A visual's scripts can still
  learn whether an image file exists and its size, by loading a guessed path; an agent's visual learns nothing it
  could not read itself, and an html fence in a doc the docs browser renders, the one source the agent did not
  write, could send that over WebRTC. That leak is accepted: it reveals only image files' existence and size, and
  closing it would mean each frame carrying where its source came from.
- **Local videos play like a GIF.** Agents sent a flow as a row of stills in order, and the user wanted the motion
  itself. `![alt](/Users/me/flow.mp4)` draws a `video.md-picture` that plays muted on a loop with its controls, at
  an image's size cap; the alt text is its title and label. A video loads and seeks by byte range, so the local
  route answers a `Range` request with 206 and those bytes (`serveLocalMedia` in
  `src/main/data-protocol/local-media.ts`, over `byteRangeOf`), 416 for a range past the end, and the whole file
  otherwise, opening the file before it answers so an unreadable one is a 404; the page's and each frame's CSP allow
  `media-src wigley-visual:`. The scheme needs no `stream` privilege: a drive run played and seeked a clip without it.
  Only mp4 and webm are served, the types Chromium plays: a `.mov` often holds a codec it cannot. The markdown mount
  carries a shown video into the next draw in place of the new one of the same source, so a streaming reply's
  redraws do not start a playing clip over.
- **A served document, not `srcdoc`.** A `srcdoc`, `data:` or `blob:` frame inherits the page's CSP, which forbids
  inline script. A document served on its own scheme carries its own CSP header.
- **Kept by content hash, in memory.** The same source always gets the same URL, so a redraw or a page reload
  serves it again with no state to sync. Nothing is written to disk but a form's copies of the page files it names and
  its pictures of the pages it signs off.
- **Everywhere markdown renders, except the user's own messages.** Agent replies, forms rounds, the primer and the
  docs browser all render visuals, since an agent may put a mockup in any of them. A user message and a
  non-markdown file in the docs browser keep their html block as code (`liveFences: false`), so pasting a snippet into
  chat or opening an `.html` file does not run it.
- **One fence registry in the core.** `addFence` on the markdown service is the extension point; html is a live
  contribution (it runs its source) and the built-in `diff` a non-live one (it only formats), so one fence rule
  serves chat-style and document rendering. A draw with `liveFences: false` skips only the live contributions.
  `:::name` blocks register beside fences, through `addBlock` (the `markdown-blocks` plugin adds `:::changes`,
  `:::tree` and `:::details`); the adapter keeps the block syntax, and a block's render returns HTML.
- **The adapter stays strings; the mount owns the DOM.** `MarkdownRenderer` stays the markdown-it adapter and
  returns HTML text. One page module draws markdown into an element and owns the live parts: hydrating fences,
  reusing them across redraws, disposing them.
- **Loaded once per source.** Replies stream, and the default chat layout redraws the whole entry on each chunk. A
  mounted view is reused while its language, closed flag and source are unchanged, and an open block shows a "drawing visual…" card, so the
  frame loads exactly once, when its source is complete.
- **No height cap.** The frame takes its content's full height, reported from inside, and the transcript stays
  pinned to the bottom as it grows. The frame document hides its vertical overflow, so no scrollbar narrows a
  visual whose height follows its width. A visual wider than the column scrolls sideways inline, the frame adding
  the horizontal scrollbar's thickness to the reported height so the bar covers none of it, and reads whole in the
  full-size overlay. One pure function, `decideHeightReport` in `src/main/data-protocol/visual-height.ts`, decides
  each report; the bootstrap carries its source text. It compares each measurement against a baseline: the root and
  viewport of the last report, moved to the latest measurement whenever one comes in at the reported height. A
  root whose height follows the viewport (`min-height: 100vh`) grows with each frame resize, so a measurement whose
  root grew by exactly what the viewport grew since the baseline is dropped, keeping the baseline, instead of
  growing the frame without end. Known limit: such a visual that is wider than the column settles with its root one
  bar taller than its content once its content grows past the frame (300 settled at 315, grown to 400, settles at
  430 where 415 fits), and content that grows or shrinks inside its `100vh` root is never reported.
- **The theme reaches in live.** The frame host posts the whole token set, then reduced transparency, then the font
  settings (the order `src/renderer/theme.ts` applies them) on load and on every theme change. Tokens reference each
  other, so a subset would break.
  The theme arrives after the frame's own scripts ran, so the frame stays hidden until the first theme message and
  never paints unthemed.
- **Reading width by default, wide on the agent's mark or the user's flip.** A visual's frame takes its
  block's width, and prose keeps the reading width (`prose-measure`) block by block, so a visual that fits its
  panes to its width drew squeezed. The app cannot tell such a visual is wide from inside it, so the agent says so:
  `<meta name="visual-width" content="wide">` in the document opens it at the column's whole width, a visual in a
  list or quote widening the whole block around it. `w` on the focused chat entry flips the visual `v` opens at, and
  each visual's widen control flips that visual. The
  width lives on the visual's host for the view's life: a redraw keeps it, a page reload goes back to the mark.
  Letting the whole column take the pane's width was tried and dropped: every line of prose ran the full pane.
- **Focus.** A click gives the visual the user's clicks and typing; `Esc` inside it hands focus back to the page.
- **Overlay.** `v` on the focused chat entry opens its visuals and pictures full size, at the first one in the cursor's block when it holds one; `h`/`l` move between them and `Esc` closes.
  Each visual also carries an expand control, which is the route outside chat. A picture has none: a click on it opens
  it, wherever markdown draws it, and does nothing else: in a form's choice it does not pick the choice.
- **No library.** Agents draw flowcharts as SVG by hand. A Mermaid or chart renderer is one more fence contribution
  later, and any package is the user's per-package ask.

## Rejected

- **Inlining local images as `data:` URIs when main serves a visual.** Main would rewrite the source's image
  references before serving it; the frame's CSP would stay as it was, but markdown images outside a visual would
  still need a route of their own, so it would make two.
- **Turning on markdown-it's raw HTML.** The HTML would run in the app's own page, beside the Bridge, and the page's
  CSP would block its scripts anyway.
- **A chat-only renderer.** It would leave forms, the primer and docs without visuals and add a second fence path
  beside the core one.
- **Serving from chat's held entries by id.** It would tie visuals to chat and make main parse markdown again to find
  the fence; the hash route serves any markdown owner.
