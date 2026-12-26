// Pure geometry, no device APIs, so it can be tested with plain node.

export function bbox(points) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const p of points) {
    if (p.x < left) left = p.x;
    if (p.y < top) top = p.y;
    if (p.x > right) right = p.x;
    if (p.y > bottom) bottom = p.y;
  }
  return { left, top, right, bottom };
}

export function boxesOverlap(a, b, margin = 0) {
  return (
    a.left - margin <= b.right &&
    b.left - margin <= a.right &&
    a.top - margin <= b.bottom &&
    b.top - margin <= a.bottom
  );
}

function cross(ax, ay, bx, by) {
  return ax * by - ay * bx;
}

// Whether segment p1-p2 intersects segment p3-p4 (touching counts).
function segmentsIntersect(p1, p2, p3, p4) {
  const d1x = p2.x - p1.x;
  const d1y = p2.y - p1.y;
  const d2x = p4.x - p3.x;
  const d2y = p4.y - p3.y;
  const denom = cross(d1x, d1y, d2x, d2y);
  const ex = p3.x - p1.x;
  const ey = p3.y - p1.y;
  if (denom === 0) {
    // Parallel. Collinear overlap is rare with real strokes, so ignore it.
    return false;
  }
  const t = cross(ex, ey, d2x, d2y) / denom;
  const u = cross(ex, ey, d1x, d1y) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

// Whether polyline a crosses polyline b anywhere.
export function polylinesCross(a, b) {
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      if (segmentsIntersect(a[i - 1], a[i], b[j - 1], b[j])) {
        return true;
      }
    }
  }
  return false;
}

export function unionBoxes(boxes) {
  return {
    left: Math.min(...boxes.map(b => b.left)),
    top: Math.min(...boxes.map(b => b.top)),
    right: Math.max(...boxes.map(b => b.right)),
    bottom: Math.max(...boxes.map(b => b.bottom)),
  };
}

export function growAndClamp(box, margin, width, height) {
  return {
    left: Math.max(0, Math.floor(box.left - margin)),
    top: Math.max(0, Math.floor(box.top - margin)),
    right: Math.min(width, Math.ceil(box.right + margin)),
    bottom: Math.min(height, Math.ceil(box.bottom + margin)),
  };
}

// Whether the stroke ends near where it started, like a drawn circle: the gap
// between its ends is at most `tolerance` of the larger side of its box.
export function isClosed(points, tolerance) {
  if (points.length < 3) {
    return false;
  }
  const box = bbox(points);
  const size = Math.max(box.right - box.left, box.bottom - box.top);
  const first = points[0];
  const last = points[points.length - 1];
  return Math.hypot(last.x - first.x, last.y - first.y) <= tolerance * size;
}

// Ray casting. The polygon is closed implicitly from its last point to its first.
function pointInPolygon(p, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

// Share of the points that lie inside the polygon, 0 to 1.
export function fractionInside(points, polygon) {
  if (points.length === 0) {
    return 0;
  }
  let n = 0;
  for (const p of points) {
    if (pointInPolygon(p, polygon)) {
      n++;
    }
  }
  return n / points.length;
}

// Where segments p1-p2 and p3-p4 cross, or null.
function crossingPoint(p1, p2, p3, p4) {
  if (!segmentsIntersect(p1, p2, p3, p4)) {
    return null;
  }
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const ex = p4.x - p3.x;
  const ey = p4.y - p3.y;
  const t = cross(p3.x - p1.x, p3.y - p1.y, ex, ey) / cross(dx, dy, ex, ey);
  return { x: p1.x + t * dx, y: p1.y + t * dy };
}

function pathLength(points) {
  let n = 0;
  for (let i = 1; i < points.length; i++) {
    n += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return n;
}

// Drops points closer than `step` to the last one kept.
function thin(points, step) {
  const out = [points[0]];
  for (const p of points) {
    const q = out[out.length - 1];
    if (Math.hypot(p.x - q.x, p.y - q.y) >= step) {
      out.push(p);
    }
  }
  return out;
}

// How far right of the crossing the path gets, relative to how far it strays
// up or down, within `reach` of the crossing: 1 is straight right.
function rightness(at, path, reach) {
  let end = at;
  for (const p of path) {
    end = p;
    if (Math.hypot(p.x - at.x, p.y - at.y) >= reach) {
      break;
    }
  }
  const d = Math.hypot(end.x - at.x, end.y - at.y);
  return d === 0 ? -1 : (end.x - at.x) / d;
}

// A stroke may start with a fish: an infinity sign with the right half of its
// right loop cut off. The pen starts at a tail tip on the right, goes left
// around the body, crosses its own path and carries on to the right, straight
// into whatever it should select. Returns the stroke after the fish, or null
// when it does not start with one.
export function afterFish(points, minBody, maxBody, explain = () => {}) {
  const no = why => {
    explain(why);
    return null;
  };
  if (points.length < 8) {
    return no('too few points');
  }
  // A small fish is often drawn with hardly any first tail, so that the path
  // only just reaches it. Lengthen that tail a little, straight back.
  const first = points[0];
  const next = points.find(p => Math.hypot(p.x - first.x, p.y - first.y) >= minBody / 3);
  if (!next) {
    return no('too small');
  }
  const back = minBody / 2 / Math.hypot(next.x - first.x, next.y - first.y);
  const start = {
    x: first.x + (first.x - next.x) * back,
    y: first.y + (first.y - next.y) * back,
  };
  const path = thin([start, ...points], minBody / 15);
  // The body is the first loop the stroke closes.
  let i = 0;
  let j = 0;
  let at = null;
  for (j = 3; j < path.length && !at; j++) {
    for (i = 1; i < j - 1; i++) {
      at = crossingPoint(path[i - 1], path[i], path[j - 1], path[j]);
      if (at && pathLength(path.slice(i, j)) < minBody) {
        at = null; // a hook where the pen landed, or jitter
      }
      if (at) {
        break;
      }
    }
    if (at) {
      break;
    }
  }
  if (!at) {
    return no('never crosses itself');
  }

  const body = bbox([at, ...path.slice(i, j)]);
  const width = body.right - body.left;
  const height = body.bottom - body.top;
  if (width < minBody || width > maxBody || height < 0.25 * width || height > 2 * width) {
    return no(`body is ${Math.round(width)} x ${Math.round(height)}`);
  }
  // The body lies left of the crossing. In a handwritten e or l it lies above.
  if (at.x - body.left < 0.6 * width) {
    return no('body is not left of the crossing');
  }

  // Both halves of the tail point right.
  const lead = [at, ...path.slice(0, i).reverse()];
  const leadLength = pathLength(lead);
  if (leadLength < 0.1 * width || leadLength > 2.5 * width) {
    return no(`first tail is ${Math.round(leadLength)}, body ${Math.round(width)}`);
  }
  const rest = [at, ...path.slice(j)];
  if (rightness(at, lead, leadLength) < 0 || rightness(at, rest, 0.4 * width) < 0.2) {
    return no('tails do not both point right');
  }

  // The second half of the tail is as long as the first, and selects nothing.
  let n = 0;
  let k = 1;
  while (k < rest.length && n < Math.min(leadLength, width)) {
    n += Math.hypot(rest[k].x - rest[k - 1].x, rest[k].y - rest[k - 1].y);
    k++;
  }
  const selection = rest.slice(k - 1);
  return pathLength(selection) >= 0.5 * width ? selection : no('nothing drawn after the fish');
}

// The closed outline a stroke ends with, or null. Unlike isClosed it allows a
// line leading up to the outline, as there is after a fish.
export function closingOutline(points, tolerance) {
  const last = points[points.length - 1];
  const total = pathLength(points);
  for (let i = 0; i < points.length - 3; i++) {
    const outline = points.slice(i);
    if (pathLength(outline) < 0.4 * total) {
      return null;
    }
    const box = bbox(outline);
    const w = box.right - box.left;
    const h = box.bottom - box.top;
    if (Math.hypot(last.x - points[i].x, last.y - points[i].y) > tolerance * Math.max(w, h)) {
      continue;
    }
    // An outline fills its box. A line winding back on itself does not.
    let area = 0;
    for (let a = 0, b = outline.length - 1; a < outline.length; b = a++) {
      area += cross(outline[b].x, outline[b].y, outline[a].x, outline[a].y) / 2;
    }
    if (Math.abs(area) > 0.45 * w * h) {
      return outline;
    }
  }
  return null;
}

// Whether the polyline passes through the box or ends up inside it.
export function crossesBox(points, box) {
  const { left, top, right, bottom } = box;
  if (points.some(p => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom)) {
    return true;
  }
  return polylinesCross(points, [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
    { x: left, y: top },
  ]);
}

// Share of the box that lies inside the polygon, 0 to 1.
export function boxFractionInside(box, polygon) {
  const grid = [];
  for (let i = 0.5; i < 10; i++) {
    for (let j = 0.5; j < 10; j++) {
      grid.push({
        x: box.left + ((box.right - box.left) * i) / 10,
        y: box.top + ((box.bottom - box.top) * j) / 10,
      });
    }
  }
  return fractionInside(grid, polygon);
}
