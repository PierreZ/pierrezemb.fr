# zola-paxos-slots

The theme of pierrezemb.fr. The blog reads as a Multi-Paxos replicated log: each
post is the value chosen in slot N. Only real data is printed (slot, ISO date,
slug, reading time, word count, a sha256 prefix of the rendered content), in
JetBrains Mono, next to Roboto prose. Light and dark, one CSS file, vanilla JS,
no build step, no CDN.

## Slots

A post's slot is pinned in its front matter and never computed from list
position:

```toml
[extra]
slot = 56
```

A page without `extra.slot` (a draft under `zola serve --drafts`) is not
listed anywhere. Its own page reads `proposed` instead of `slot N / chosen`
and its console reads `--slot proposed`.

## Pages

- Home (`index.html`): avatar (`extra.avatar`), `config.author`, the home
  section body, the 8 highest chosen slots, link to the full log.
- Posts (`section.html`): top 7 tags by post count, then one block per year
  with `slots a..b · n chosen`, every year with the same rows (date, title,
  reading time).
- Post (`page.html`): two mono lines under the title (slot, date, slug, then
  reading time, tags, `part k/n` when `extra.series` is set, sha256), a
  collapsed table of contents (`extra.hide_table_of_contents` hides it), an
  end-of-record line whose sha links to the Markdown source, then up to 3
  "related by tag" groups. Pages outside `posts/` get the title and the prose
  only.
- Tags (`taxonomy_list.html`, `taxonomy_single.html`), `404.html`.
- Journals: `talks.md` and `podcasts.md` (matched on `page.relative_path` in
  `page.html`, no front matter needed) render as their own log. The intro
  paragraphs stay prose, each `## year` becomes a segment header with
  `slots a..b · n entries`, each bullet a row numbered in the gutter, the first
  bullet of the page highest. The numbering follows the order in the file, and
  the page must hold only `## year` headings and flat bullet lists after the
  intro.

## Console

A few mono lines under the nav, on every page. Line 1 is the command, the rest
its result:

```
pierre@pierrezemb.fr:~$ ./pz get --quorum --journal posts --slot 56 | render --html
✓ quorum read R=2
  sha256 be33175a
  n0,n2 · n2 corrupted → read-repaired
```

The result is printed one part per line: the read, what it returned, the
replicas contacted and their verdict.

A draft reads `--slot proposed`. The list views read
`./pz list --quorum --journal posts`, `... --journal posts --tag <tag>`,
`... --journal talks` and `... --journal podcasts`, with the slot count and the
highest slot in the result. The tags list reads
`... --journal posts --group-by tag`. Home and contact treat the site as one
tenant of the store: `./pz whoami --quorum` answers
`tenant pierre · 3 journals`, and contact reads
`./pz auth --quorum --providers` with the count of its bullets as identity
providers. Any other
page is `./pz get --quorum --path <path>` with its sha, and the 404 page is
the same read failing with `NoSuchKey`. Every line 1 ends with `| render --html`, muted
like the prompt, and wraps before it on narrow screens. Everything up to the
sha (or the counts) is rendered at build time. The rest comes from a roll made
on every load by an inline script before first paint, as in
zola-quorum-schematics: one replica of three is silently faulty and a quorum
read contacts two of them. The state is `<html data-read>`: `clean`,
`repaired` or `single-corrupt`.

`static/js/read.js` picks, once per load, the words the faulty replica holds
corrupted: about 5% of the words (1 to 20) of the `[data-replicated]` regions,
never in code, dates, headings or diagrams. A quorum read shows them as
written. When it touched the faulty replica, the result says
`nX corrupted → read-repaired` and nothing else on the page changes. The whole
console block is the toggle (role button, click, Enter or Space): it switches
to `--single` and back. A single read always lands on this load's faulty
replica: it serves the same words scrambled in red (first and last letter
kept, screen readers get the original word), turns every `[data-sha]` red and
prints `✗ single read R=1 from nX · checksum mismatch`. Switching back restores
the text exactly. The switch is typed like in a shell: a cursor erases the
flag, types the other one, and the read runs on "enter": the replicas
contacted and their answers are printed one line at a time (`#term-log`, they
stay above the result until the next toggle), then the final result, and
the words flip one after the other down the page (all instant under
`prefers-reduced-motion`). A cursor always blinks at the end of line 1 (still
under `prefers-reduced-motion`). The mode is kept in `sessionStorage["bp-read"]` (`single`
or `quorum`): after a switch to single, every page with a console opens in the
single read, until the console is clicked back to quorum. The inline script
applies it before first paint and hides the `[data-replicated]` text
(`<html data-read-pending>`) until `read.js` has scrambled it, so clean text
does not flash: that text is blank for a moment instead, and shows after 3s
if `read.js` never runs. A page restored from the back/forward cache follows
the stored mode. The 404 ignores it and keeps it.
Scrambling is a text change, not motion, so it also happens under
`prefers-reduced-motion`, only the color transition is dropped there. The 404
console is not a toggle. `window.readMode.set("single" | "quorum")` does the
same from code. Words are wrapped in place, so mermaid diagrams and the
site's `replication_sim` widget are never rewritten.

## Shortcodes

`mermaid()`, `youtube(id, title?, autoplay?, class?)`, `quote(author?,
source?)`, `note(title?)`, same names and arguments as zola-quorum-schematics.
Mermaid is vendored and lazy-loaded, it follows the color scheme. Diagram text
is 14px. A diagram keeps its natural size when it fits, it is never scaled
up. On screens of 1200px and more it may grow up to 900px, centered on the
column, and a diagram naturally wider than 900px (`.wide`, set by
`mermaid-init.js`) may use the viewport width minus 48px on each side, still
centered on the column. Anything wider than its space is scaled down to fit.

## Config read

`title`, `description`, `author`, `generate_feeds`, `build_search_index`,
`[markdown.highlighting]` with `style = "class"` (the theme links
`giallo-light.css` and `giallo-dark.css` and swaps them), and under `[extra]`:
`logo`, `avatar`, `nav`, `social`, `search.enabled`, `favicon.legacy`,
`plausible.src` (or `plausible.domain`), `twitter.site`, `twitter.creator`,
`og_image`, `og_locale`, `theme_color`. Per page: `extra.slot`,
`extra.canonical`, `extra.image`, `extra.series`, `extra.series_part`,
`extra.hide_table_of_contents`. `ZOLA_SOURCE_REVISION` (env) picks the Git
revision of the Markdown source links, `master` by default.

The color scheme is stored in `localStorage["bp-theme"]` (`light` or `dark`),
the key of the previous theme, whose `blueprint` and `cyanotype` values are
read as `light` and `dark`. The OS preference is the default.

## Fonts

Roboto (variable, upright and italic, the same files as zola-quorum-schematics)
for prose, and JetBrains Mono (variable,
`fonts/webfonts/JetBrainsMono[wght].woff2` from the JetBrains/JetBrainsMono
repository at commit 02bb50b082) for machine data and code. JetBrains Mono is
under the SIL Open Font License 1.1, see `static/fonts/JetBrainsMono-OFL.txt`.
