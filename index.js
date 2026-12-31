// Better Select: select strokes by drawing across or around them, or erase them.
//
// A sign is one stroke: a line drawn after a tap on the sidebar button, a line
// with a fish at one end, see afterFish, or a line with a backwards fish, see
// afterBackwardsFish. When the pen lifts, the sign is removed and the native lasso
// takes what the line is about, the same way for all three:
//   - every stroke it crosses, however it winds
//   - or, when it ends near where it started, what is mostly inside
// The lasso takes a rectangle, so it also takes any stroke that lies fully inside
// the box around those. After a backwards fish all of it is deleted, which can be
// undone, unless there is more than handwriting and shapes in it.

import { AppRegistry, Image } from 'react-native';
import { PluginManager, PluginCommAPI, PluginFileAPI, PluginNoteAPI } from 'sn-plugin-lib';
import {
  bbox,
  grow,
  contains,
  sameBox,
  unionBoxes,
  boxesOverlap,
  crossesBox,
  boxFractionInside,
  polylinesTouch,
  fractionInside,
  afterFish,
  afterBackwardsFish,
  closingOutline,
  shapeOutline,
} from './geometry';
import { settings, loadSettings } from './settings';
import SettingsPage from './SettingsPage';
import { name as appName } from './app.json';

const BUTTON = 100;
// ElementType.TYPE_STROKE; sn-plugin-lib does not export ElementType.
const TYPE_STROKE = 0;
// The device's own lasso also reports its path as a pen up, with this pen type.
const LASSO_PEN = 4;

// Sizes are in pixels, about 12 to a mm on a Nomad.
//
// Size of a fish's body. Raise the minimum if writing triggers it.
const SIGN_MIN = 12;
const SIGN_MAX = 300;
// Strokes this close have ink that touches.
const TOUCH = 5;
const LASSO_MARGIN = 6;
// Links and headings are framed a little outside their strokes.
const ITEM_MARGIN = 6;
// How near a link counts when nothing is hit. The pen leaves no ink inside a
// link, so a stroke may end at its frame, which can be well outside its strokes.
const ITEM_REACH = 70;

// A line is an outline when its ends are at most this share of its size apart, or
// up to the second when it crosses nothing.
const CLOSED_GAP = 0.35;
const OPEN_GAP = 0.8;
// Share of something that must lie inside an outline to count.
const MOSTLY_INSIDE = 0.5;

const PERMISSIONS = ['plugin.permission.FILE:READ', 'plugin.permission.FILE:WRITE'];

// How long the pen has to be off the page before the page is read, in ms.
const PEN_REST = 500;

let armed = false;

AppRegistry.registerComponent(appName, () => SettingsPage);
PluginManager.init();
loadSettings().catch(() => {});

PluginManager.registerConfigButton().catch(() => {});
PluginManager.registerConfigButtonListener({
  onClick() {
    PluginManager.showPluginView().catch(() => {});
  },
});

PluginManager.registerButton(1, ['NOTE'], {
  id: BUTTON,
  name: 'Better select',
  icon: Image.resolveAssetSource(require('./assets/icon.png')).uri,
  showType: 0,
});

PluginManager.registerButtonListener({
  onButtonPress(event) {
    if (event.id === BUTTON) {
      armed = true;
      refused = false;
      permitted().then(ok => {
        armed = armed && ok;
      });
    }
  },
});

// Whether the plugin may read and change notes. Asks for what is missing. After a no
// it asks again only when the button is tapped, as writing can look like a sign.
let refused = false;
async function permitted() {
  try {
    for (const permission of PERMISSIONS) {
      if ((await PluginManager.hasPermission(permission)) > 0) {
        continue;
      }
      const answer = refused ? 0 : await PluginManager.requestPermission(permission);
      if (answer <= 0) {
        refused = answer === 0;
        return false;
      }
    }
  } catch {
    // Older firmware has no permissions to ask for.
  }
  return true;
}

// Changing the page while the pen is writing makes the note drop that stroke, or
// crash. So keep track of the pen, and carry out one sign at a time.
const pen = { down: false, moved: 0, strokes: 0 };
let queue = Promise.resolve();
let busySince = 0;

PluginManager.registerMotionListener(1, {
  onMsg({ toolType, action }) {
    if (toolType === 2) {
      pen.down = action === 0 || action === 2;
      pen.moved = Date.now();
      pen.strokes += action === 0 ? 1 : 0;
    }
  },
});

// Waits until the pen has been off the page this long. It counts as lifted when
// it is silent for long, in case the event for that was missed. Timers do not run
// while the plugin has no view, so wait by asking for something.
async function penUp(rest = 0) {
  const start = Date.now();
  while (Date.now() - pen.moved < (pen.down ? 1500 : rest)) {
    if (Date.now() - start > 20000) {
      throw new Error('the pen never rests');
    }
    await PluginCommAPI.getCurrentPageNum();
  }
}

PluginManager.registerEventListener('event_pen_up', 1, {
  onMsg(elements) {
    const byButton = armed;
    armed = false;
    onStroke(elements, byButton).catch(() => {});
  },
});

// Runs after every stroke, so it looks at the stroke alone, and touches the page
// only when that is a sign.
async function onStroke(elements, byButton) {
  const line = (Array.isArray(elements) ? elements : [])
    .filter(e => e.type === TYPE_STROKE)
    .pop();
  if (!line || (!byButton && line.stroke?.penType === LASSO_PEN)) {
    return;
  }
  const points = await readPoints(line);
  release([line]);
  const sign = byButton ? { path: points } : signIn(points);
  if (!sign) {
    return;
  }
  // A call to the device can hang. Do not let that stop the plugin for good.
  if (busySince && Date.now() - busySince > 60000) {
    queue = Promise.resolve();
  }
  queue = queue.then(async () => {
    busySince = Date.now();
    await penUp(PEN_REST)
      .then(permitted)
      .then(ok => ok && carryOut(line, points, sign))
      .catch(() => {});
    busySince = 0;
  });
}

// The sign a stroke is: the path that goes with a fish, which may come first or last
// in the stroke, and whether to erase, as after a backwards one. Left-handed
// signs are the same ones in a mirror.
function signIn(points) {
  const flip = path => path.map(p => ({ x: -p.x, y: p.y }));
  const mirror = path => (settings.leftHanded ? flip(path) : path);
  const facing = mirror(points);
  const erased = afterBackwardsFish(facing, SIGN_MIN, SIGN_MAX);
  if (erased) {
    return { path: mirror(erased), erase: true };
  }
  // Many words end in something like a fish, so one that comes last has to be as
  // clear as a backwards one, which it is in a mirror.
  const path =
    afterFish(facing, SIGN_MIN, SIGN_MAX) ??
    (afterBackwardsFish(flip(facing), SIGN_MIN, SIGN_MAX) &&
      afterFish([...facing].reverse(), SIGN_MIN, SIGN_MAX));
  return path && { path: mirror(path) };
}

async function carryOut(line, points, sign) {
  let found;
  let strokes;
  do {
    await penUp(PEN_REST);
    strokes = pen.strokes;
    found = await look(line, points, sign.path);
  } while (found && pen.strokes !== strokes);
  if (!found) {
    return;
  }

  const { page, size, drawn, strokes: others, items, taken, box } = found;
  const rect = lassoRect(box, size);
  const around = lassoRect(unionBoxes([drawn.box, box]), size);
  const linked = others.filter(s => items.some(item => item.members.includes(s.num)));
  const erase =
    sign.erase && taken.length === 0 && ![...items, ...linked].some(o => contains(rect, o.box));

  // Removing the sign on its own clears the undo history, but deleting it from the
  // lasso does not. So do that, along with what it erases or else by itself, when the
  // lasso takes nothing more. It may take shapes and items it only touches.
  const takes = (area, { e, box: b, points: outline }) => {
    if (e.type === TYPE_STROKE) {
      return contains(area, b);
    }
    return outline ? crossesBox(outline, area) : boxesOverlap(area, b);
  };
  const takesOnly = (area, wanted) =>
    ![...others, ...items].some(o => takes(area, o) && !(wanted && takes(wanted, o)));
  const allInk = lassoed => lassoed.every(isInk);
  if (erase && takesOnly(around, rect) && (await lassoDelete(around, allInk))) {
    return;
  }
  const own = lassoRect(drawn.box, size);
  if (!takesOnly(own) || !(await lassoDelete(own, lassoed => lassoed.length === 1))) {
    // Right after another sign the page that is read can be an old one, where the
    // strokes have other numbers. Saving brings it up to date.
    await penUp();
    unwrap(await PluginNoteAPI.saveCurrentNote());
    const now = await readPage(line, points);
    if (!now) {
      return;
    }
    await penUp();
    unwrap(await PluginCommAPI.deletePageElements([now.drawn.num], page));
  }
  if (!erase || !(await lassoDelete(rect, allInk))) {
    await penUp();
    await PluginCommAPI.lassoElements(rect);
  }
}

// Deletes what the lasso takes in the rectangle if that passes the check, as it may
// take more than expected, and tells if it did.
async function lassoDelete(rect, check) {
  await penUp();
  await PluginCommAPI.lassoElements(rect);
  const lassoed = unwrap(await PluginCommAPI.getLassoElements());
  const ok = check(lassoed);
  release(lassoed);
  await penUp();
  if (ok) {
    unwrap(await PluginCommAPI.deleteLassoElements());
    await penUp();
  }
  await PluginCommAPI.setLassoBoxState(2);
  return ok;
}

// With some room around it, in whole pixels, and within the page.
function lassoRect(box, { width, height }) {
  const { left, top, right, bottom } = grow(box, LASSO_MARGIN);
  return {
    left: Math.max(0, Math.floor(left)),
    top: Math.max(0, Math.floor(top)),
    right: Math.min(width, Math.ceil(right)),
    bottom: Math.min(height, Math.ceil(bottom)),
  };
}

// What a sign is about on the page, or null when that is nothing: then it was not
// meant as a sign, and the ink stays.
async function look(stroke, points, path) {
  const on = await readPage(stroke, points);
  if (!on) {
    return null;
  }
  const outline = closingOutline(path, CLOSED_GAP);
  if (outline) {
    return pick(on, null, outline);
  }
  if (!pick(on, path)) {
    return pick(on, null, closingOutline(path, OPEN_GAP));
  }
  // A line also takes what fits in its own box, so lifting its end above a word
  // takes what sits above it, like the dot of an i.
  return pick(on, path, null, bbox(path));
}

// The strokes hit and the items taken by a path that goes over them, by an outline
// they are mostly inside, or by a box they fit in, with the box around it all.
// Or null.
function pick(on, path, outline, within) {
  const inside = share => outline && share(outline) >= MOSTLY_INSIDE;
  const fits = ({ box }) => within && contains(within, box);
  const over = ({ box, points }) =>
    path && boxesOverlap(grow(box, TOUCH), bbox(path)) && polylinesTouch(path, points, TOUCH);
  const hit = on.strokes.filter(s =>
    s.e.layerNum === on.drawn.e.layerNum &&
    (over(s) || fits(s) || inside(o => fractionInside(s.points, o))));

  // A link or heading goes as a whole, so touching any part of it is enough. A
  // picture often lies under other ink, so going over it counts only when nothing
  // else is hit, like coming near a link.
  const reaches = (item, by) => path && crossesBox(path, grow(item.box, by));
  const nums = hit.map(s => s.num);
  let taken = on.items.filter(item =>
    fits(item) ||
    inside(o => boxFractionInside(item.box, o)) ||
    item.members.some(n => nums.includes(n)) ||
    (!item.e.picture && reaches(item, 0)));
  if (hit.length === 0 && taken.length === 0) {
    taken = on.items.filter(item => reaches(item, item.e.picture ? 0 : ITEM_REACH));
  }
  const all = [...hit, ...taken];
  return all.length > 0 ? { ...on, hit, taken, box: unionBoxes(all.map(({ box }) => box)) } : null;
}

// The page with its strokes and other items, and the drawn stroke on it, or null
// when that is not there.
async function readPage(line, points) {
  const path = unwrap(await PluginCommAPI.getCurrentFilePath());
  const page = unwrap(await PluginCommAPI.getCurrentPageNum());
  const size = unwrap(await PluginFileAPI.getPageSize(path, page));
  const elements = unwrap(await PluginFileAPI.getElements(page, path));

  const all = [];
  const inks = elements.filter(isInk);
  while (inks.length > 0) {
    const read = inks.splice(0, 50).map(async e => {
      const own = await readPoints(e);
      return { e, num: e.numInPage, points: own, box: bbox(own) };
    });
    all.push(...(await Promise.all(read)).filter(s => s.points.length > 0));
  }
  release(elements);

  // The number decides what is deleted, so find the stroke by its place. A link
  // can hide a part of it: then go by the number it came with, if it lies there.
  const box = bbox(points);
  const drawn =
    all.filter(s => sameBox(s.box, box)).pop() ??
    all.find(s => s.num === line.numInPage && (contains(box, s.box) || contains(s.box, box)));
  // The page may have been turned meanwhile.
  if (!drawn || unwrap(await PluginCommAPI.getCurrentPageNum()) !== page) {
    return null;
  }

  const strokes = all.filter(s => s !== drawn);
  const strokeBoxes = new Map(strokes.map(s => [s.num, s.box]));
  const items = elements
    .filter(e => !isInk(e))
    .map(e => ({
      e,
      box: itemBox(e, strokeBoxes),
      members: (e.link ?? e.title)?.controlTrailNums ?? [],
    }))
    .filter(item => item.box);
  return { page, size, drawn, strokes, items };
}

// Handwriting, and the shapes the device makes of it when the pen is held still:
// both are lines on the page, and handled alike.
function isInk({ type, geometry, fiveStar }) {
  return type === TYPE_STROKE || Boolean(geometry ?? fiveStar);
}

async function readPoints({ stroke, geometry, fiveStar }) {
  if (geometry ?? fiveStar) {
    return shapeOutline(geometry ?? fiveStar);
  }
  const n = (await stroke?.points?.size()) ?? 0;
  return n > 0 ? stroke.points.getRange(0, n) : [];
}

// Frees what the device keeps in memory for these elements. Never all there is:
// the next stroke may be waiting in it.
function release(elements) {
  elements.filter(e => e.uuid).forEach(e => PluginCommAPI.recycleElement(e.uuid));
}

// Some calls succeed with false for not done.
function unwrap(res) {
  if (!res?.success || res.result === false) {
    throw new Error(res?.error?.message ?? 'plugin API call failed');
  }
  return res.result;
}

// The box of a link, heading, text box or picture, or null. Links and headings
// made from handwriting also cover the strokes they list.
function itemBox(element, strokeBoxes) {
  const { link, title, textBox, picture } = element;
  const placed = link ?? title;
  const boxes = [];
  if (placed) {
    if (placed.width > 0 && placed.height > 0) {
      boxes.push({
        left: placed.X,
        top: placed.Y,
        right: placed.X + placed.width,
        bottom: placed.Y + placed.height,
      });
    }
    for (const n of placed.controlTrailNums ?? []) {
      if (strokeBoxes.has(n)) {
        boxes.push(strokeBoxes.get(n));
      }
    }
  }
  const rect = textBox?.textRect ?? picture?.rect;
  if (rect && rect.right > rect.left && rect.bottom > rect.top) {
    boxes.push(rect);
  }
  return boxes.length > 0 ? grow(unionBoxes(boxes), ITEM_MARGIN) : null;
}
