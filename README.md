# Better Select

A Supernote plugin that selects handwriting by drawing across or around it,
instead of tracing a lasso fully around every stroke. It also erases.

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

Links, headings, text boxes and pictures are selected whole when the line
touches them or the circle holds most of them.

The stroke disappears and the normal lasso selection appears, with its usual
toolbar. A line may wind up and down through the letters. A circle only has
to end near where it started.

## The fish: select without the button

Start the stroke with a small fish and carry on into the line, hook or circle
without lifting the pen:

```
╭──╮ ╱  start here
│   ╳
╰──╯ ╲━━━H━━e━━l━━l━━o
```

Start at the tip of the tail, go left around the body and cross your own line.
The body can be as small as 1–2 mm, but it has to be on the left, with the tail
you start on pointing right. A fish that turns into a round loop, and leaves
straight up or down, works too if the line after it is long.

You can also draw it the other way: the line first, and the fish at the end.

After a fish a circle can be quite open. If the line crosses nothing, it
selects what it wraps around instead.

A line or fish that selects nothing stays on the page as ink. If your handwriting
triggers it, raise `SIGN_MIN` in `index.js`.

## The backwards fish: erase

Turn the fish around, and the same line, hook or circle erases instead:

```
            start here  ╲ ╭──╮
                         ╳   │
H━━e━━l━━l━━o━━━━━━━━━━━╱ ╰──╯
```

It follows the same rules as the fish, and can be as pointed as a triangle.

It erases handwriting and shapes, also what lies fully inside the box around the line
and what it hits. Undo brings it back. With a link, heading, text box or picture among it, it
selects instead.

You can draw several in a row. They go after a short pause.

## Examples

Drawn on the left, the result on the right. From a simulation.

| Fish | Backwards fish |
| --- | --- |
| ![Examples of selecting](docs/select.png) | ![Examples of erasing](docs/erase.png) |

Some more:

![More examples](docs/more.png)

## Left-handed

Open **Settings → Apps → Plugins → Better Select** and its settings to choose
**Left-handed**. The two fish then swap: this one selects, and the other one erases.

```
            start here  ╲ ╭──╮
                         ╳   │
H━━e━━l━━l━━o━━━━━━━━━━━╱ ╰──╯
```

## Limitations

Undo may bring the fish back too. Selecting clears the note's undo history when
other ink lies in the box around the fish, as when you circle something. Erasing
rarely does.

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
4. The first time you use it in a note, choose **Always allow** when it asks to
   read and modify files. It reads the strokes on the current page, and deletes
   the stroke you drew and what you erase.

To update, uninstall the old version first and install the new one the same
way. You may have to choose left-handed again.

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

The plugin is plain JavaScript on
[sn-plugin-lib](https://www.npmjs.com/package/sn-plugin-lib), without native
code. The selecting and erasing is in `index.js`, the geometry in
`geometry.js`, and the settings in `settings.js` and `SettingsPage.js`.
