# Better Select

A Supernote plugin that selects handwriting by drawing across or around it,
instead of tracing a lasso fully around every stroke.

Tap **Better select** in the note sidebar and draw one stroke. When you lift
the pen the stroke disappears and the normal lasso selection appears, with its
usual toolbar (move, copy, delete, and so on):

- **A line** selects every stroke it crosses, like the eraser removes every
  stroke it touches. It may be straight or wind up and down through the
  letters.
- **A circle**, a stroke that ends close to where it started, selects every
  stroke that lies mostly inside it, even ones it doesn't touch.

The button arms the plugin for one stroke. Tap it again for the next
selection. The built-in lasso still works as before.

## Limitation

Plugins can only ask the Supernote to lasso a rectangle, and the lasso selects
every stroke that lies completely inside it. So besides the strokes you
crossed or circled, any stroke lying fully inside the box around them is
selected too, such as the dot of an "i" when you cross its stem and a taller
letter.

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

Needs Node.js and Python 3.

```sh
npm install
./build.sh
```

This writes `BetterSelect.snplg`, with version `dev`. Every push to `main`
builds a release named after the commit's date and short hash, such as
`2026-12-21-01834a9`, and that name is also the version shown on the device.

The plugin is plain JavaScript on
[sn-plugin-lib](https://www.npmjs.com/package/sn-plugin-lib), without native
code. The selection logic is in `index.js` and the geometry in `geometry.js`.
