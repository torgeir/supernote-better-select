// Better Select: select strokes by drawing across or around them.
//
// Tap the sidebar button, then draw one stroke. When the pen lifts, that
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
} from './geometry';
import { name as appName } from './app.json';

const BUTTON = 100;
// ElementType.TYPE_STROKE; sn-plugin-lib does not export ElementType.
const TYPE_STROKE = 0;
const LASSO_MARGIN = 6;
// A stroke whose ends are at most this share of its size apart is a closed
// outline, anything else selects what it crosses.
const CLOSED_GAP = 0.35;
// Share of a stroke's points that must lie inside an outline to select it.
const MOSTLY_INSIDE = 0.5;

let armed = false;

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
    if (!armed) {
      return;
    }
    armed = false;
    selectWith(elements).catch(() => {});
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

async function selectWith(penUpElements) {
  const line = (Array.isArray(penUpElements) ? penUpElements : [])
    .filter(e => e.type === TYPE_STROKE)
    .pop();
  if (!line) {
    return;
  }
  try {
    const path = unwrap(await PluginCommAPI.getCurrentFilePath());
    const page = unwrap(await PluginCommAPI.getCurrentPageNum());
    const size = unwrap(await PluginFileAPI.getPageSize(path, page));

    const linePoints = await readPoints(line);
    const lineBox = bbox(linePoints);
    const isOutline = isClosed(linePoints, CLOSED_GAP);

    const picked = [];
    for (const e of unwrap(await PluginFileAPI.getElements(page, path))) {
      if (e.type !== TYPE_STROKE || e.uuid === line.uuid || e.numInPage === line.numInPage) {
        continue;
      }
      const points = await readPoints(e);
      if (points.length === 0) {
        continue;
      }
      const box = bbox(points);
      if (!boxesOverlap(box, lineBox)) {
        continue;
      }
      const hit = isOutline
        ? fractionInside(points, linePoints) >= MOSTLY_INSIDE
        : polylinesCross(linePoints, points);
      if (hit) {
        picked.push(box);
      }
    }

    await PluginCommAPI.deletePageElements([line.numInPage], page);

    if (picked.length > 0) {
      // A line's own extent counts too, so lifting its end above a word also
      // takes what sits above it, like the dot of an i.
      const boxes = isOutline ? picked : [...picked, lineBox];
      const rect = growAndClamp(unionBoxes(boxes), LASSO_MARGIN, size.width, size.height);
      await PluginCommAPI.lassoElements(rect);
    }
  } finally {
    PluginCommAPI.clearElementCache();
  }
}
