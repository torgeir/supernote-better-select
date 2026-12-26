// Better Select: select strokes by drawing across or around them.
//
// Tap the sidebar button, then draw one stroke. Or skip the button and start
// the stroke with a fish, see afterFish. When the pen lifts, that
// stroke is removed and the native lasso selects:
//   - by default: every stroke it crosses, however it winds
//   - a closed shape, ending near where it started: every stroke mostly
//     inside it
// The lasso can only select by rectangle, so it also takes any stroke lying
// fully inside the box around the selected strokes, and for a line, around
// the line itself.

import { AppRegistry, Image } from 'react-native';
import { PluginManager, PluginCommAPI, PluginFileAPI } from 'sn-plugin-lib';
import {
  bbox,
  boxesOverlap,
  polylinesCross,
  fractionInside,
  isClosed,
  unionBoxes,
  growAndClamp,
  afterFish,
  closingOutline,
  crossesBox,
  boxFractionInside,
} from './geometry';
import { name as appName } from './app.json';

const BUTTON = 100;
// ElementType.TYPE_STROKE; sn-plugin-lib does not export ElementType.
const TYPE_STROKE = 0;
const LASSO_MARGIN = 6;
// Links and headings are framed a little outside their strokes.
const ITEM_MARGIN = 6;
// A stroke whose ends are at most this share of its size apart is a closed
// outline, anything else selects what it crosses.
const CLOSED_GAP = 0.35;
// Share of a stroke's points that must lie inside an outline to select it.
const MOSTLY_INSIDE = 0.5;

// Width of a fish's body in pixels, about 12 to a mm on a Nomad. Raise the minimum if writing triggers it.
const FISH_MIN = 12;
const FISH_MAX = 300;
// After a fish an outline has to end this close to its start.
const FISH_CLOSED_GAP = 0.2;
// The device's own lasso also reports its path as a pen up, with this pen type.
const LASSO_PEN = 4;

let armed = false;
let busy = false;

// The host needs a registered component, even though this plugin has no view.
AppRegistry.registerComponent(appName, () => () => null);
PluginManager.init();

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
    }
  },
});

PluginManager.registerEventListener('event_pen_up', 1, {
  onMsg(elements) {
    if (busy) {
      return;
    }
    const byButton = armed;
    armed = false;
    busy = true;
    selectWith(elements, byButton)
      .catch(() => {})
      .finally(() => {
        busy = false;
      });
  },
});

async function readPoints(element) {
  const accessor = element.stroke?.points;
  if (!accessor) {
    return [];
  }
  const n = await accessor.size();
  return n > 0 ? accessor.getRange(0, n) : [];
}

function unwrap(res) {
  if (!res?.success) {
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
  if (boxes.length === 0) {
    return null;
  }
  const box = unionBoxes(boxes);
  return {
    left: box.left - ITEM_MARGIN,
    top: box.top - ITEM_MARGIN,
    right: box.right + ITEM_MARGIN,
    bottom: box.bottom + ITEM_MARGIN,
  };
}

async function selectWith(penUpElements, byButton) {
  const line = (Array.isArray(penUpElements) ? penUpElements : [])
    .filter(e => e.type === TYPE_STROKE)
    .pop();
  if (!line || (!byButton && line.stroke?.penType === LASSO_PEN)) {
    return;
  }
  // This runs after every stroke, so do not touch the page before the stroke
  // is known to select.
  const drawn = await readPoints(line);
  const linePoints = byButton ? drawn : afterFish(drawn, FISH_MIN, FISH_MAX);
  if (!linePoints) {
    return;
  }
  try {
    const path = unwrap(await PluginCommAPI.getCurrentFilePath());
    const page = unwrap(await PluginCommAPI.getCurrentPageNum());
    const size = unwrap(await PluginFileAPI.getPageSize(path, page));

    const lineBox = bbox(linePoints);
    const closed = byButton && isClosed(linePoints, CLOSED_GAP);
    const outline = closed ? linePoints : byButton ? null : closingOutline(linePoints, FISH_CLOSED_GAP);

    const picked = [];
    const items = [];
    const strokeBoxes = new Map();
    for (const e of unwrap(await PluginFileAPI.getElements(page, path))) {
      if (e.type !== TYPE_STROKE) {
        items.push(e);
        continue;
      }
      if (e.uuid === line.uuid || e.numInPage === line.numInPage) {
        continue;
      }
      const points = await readPoints(e);
      if (points.length === 0) {
        continue;
      }
      const box = bbox(points);
      strokeBoxes.set(e.numInPage, box);
      if (!boxesOverlap(box, lineBox)) {
        continue;
      }
      const hit = outline
        ? fractionInside(points, outline) >= MOSTLY_INSIDE
        : polylinesCross(linePoints, points);
      if (hit) {
        picked.push(box);
      }
    }

    // The lasso takes a link or heading only as a whole, so touching any part of
    // it picks all of it.
    for (const item of items) {
      const box = itemBox(item, strokeBoxes);
      if (!box) {
        continue;
      }
      const hit = outline
        ? boxFractionInside(box, outline) >= MOSTLY_INSIDE
        : crossesBox(linePoints, box);
      if (hit) {
        picked.push(box);
      }
    }

    // A fish that selects nothing was not meant as one: leave the ink.
    if (!byButton && picked.length === 0) {
      return;
    }

    await PluginCommAPI.deletePageElements([line.numInPage], page);

    if (picked.length > 0) {
      // A line's own extent counts too, so lifting its end above a word also
      // takes what sits above it, like the dot of an i.
      const boxes = outline ? picked : [...picked, lineBox];
      const rect = growAndClamp(unionBoxes(boxes), LASSO_MARGIN, size.width, size.height);
      await PluginCommAPI.lassoElements(rect);
    }
  } finally {
    PluginCommAPI.clearElementCache();
  }
}
