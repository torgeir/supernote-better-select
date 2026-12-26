# Better Select

A Supernote plugin that selects handwriting by drawing across or around it,
instead of tracing a lasso fully around every stroke.

Tap **Better select** in the note sidebar, then draw one stroke:

```
Line: selects what it crosses       H━━e━━l━━l━━o

                                             ┃
Hook: also takes the dot                  •  ┃
                                    H━━e━━i━━┛

Circle: selects what's inside        ╭─────────╮
                                     │  Hello  │
                                     ╰─────────╯
```

Or skip the button: start the stroke with a small fish, an infinity sign with
the right loop cut open, and carry on into the line or circle without lifting
the pen. Start at the tail, go left around the body and back out to the right.
If it selects nothing, the stroke stays on the page.

Links, headings, text boxes and pictures are selected whole when the line
touches them or the circle holds most of them.

The stroke disappears and the normal lasso selection appears, with its usual
toolbar. A line may wind up and down through the letters. A circle only has
to end near where it started.

## Limitation

Plugins can only ask the Supernote to lasso a rectangle, and the lasso selects
every stroke that lies completely inside it. So besides the strokes you
crossed or circled, any stroke lying fully inside the box around them is
selected too. For a line the box also covers the line itself, so a line
running far past the word can take a small word lying near its tail.

## Install

1. Download `BetterSelect.snplg` from the latest release.
2. Connect the Supernote to a computer and copy the file into the `MyStyle`
   folder.
3. On the Supernote open **Settings → Apps → Plugins**, tap **Add Plugin** and
   pick `BetterSelect.snplg`.
4. Allow file access when asked. The plugin reads the strokes on the current
   page and deletes the stroke you drew to select with.

To update, uninstall the old version first and install the new one the same
way.

Tested on a Nomad. It needs firmware with plugin support (Chauvet 3.30 or
newer).

## Build

Needs Node.js, Python 3 and jq.

```sh
npm install
./build.sh
```

This writes `BetterSelect.snplg`, with version `dev`. Every push to `main`
builds a release named after the commit's date and short hash, such as
`2026-12-21-01834a9`, and that name is also the version shown on the device.

There is no version to bump. `build.sh` also sets the `versionCode`, which the
device uses to tell which version is newer, to the date and hour in UTC, such
as `2026122114`. Releases use the commit's time, local builds the current time.
The version in `package.json` is not used.

The plugin is plain JavaScript on
[sn-plugin-lib](https://www.npmjs.com/package/sn-plugin-lib), without native
code. The selection logic is in `index.js` and the geometry in `geometry.js`.
