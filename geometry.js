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

export function grow(box, by) {
  return {
    left: box.left - by,
    top: box.top - by,
    right: box.right + by,
    bottom: box.bottom + by,
  };
}

// Whether the box lies inside the outer one, give or take a few pixels.
export function contains(outer, box) {
  const { left, top, right, bottom } = grow(outer, 4);
  return box.left >= left && box.top >= top && box.right <= right && box.bottom <= bottom;
}

export function sameBox(a, b) {
  return contains(a, b) && contains(b, a);
}

export function boxesOverlap(a, b) {
  return a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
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

// Whether two polylines cross or come this close to each other.
export function polylinesTouch(a, b, within) {
  if (polylinesCross(a, b)) {
    return true;
  }
  for (const [points, line] of [[a, b], [b, a]]) {
    for (const p of points) {
      for (let i = 1; i < line.length; i++) {
        if (distanceToSegment(p, line[i - 1], line[i]) <= within) {
          return true;
        }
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
export function afterFish(points, minBody, maxBody) {
  if (points.length < 8) {
    return null;
  }
  // A small fish is often drawn with hardly any first tail, so that the path
  // only just reaches it. Lengthen that tail a little, straight back.
  const first = points[0];
  const next = points.find(p => Math.hypot(p.x - first.x, p.y - first.y) >= minBody / 3);
  if (!next) {
    return null;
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
    return null;
  }

  const body = bbox([at, ...path.slice(i, j)]);
  const width = body.right - body.left;
  const height = body.bottom - body.top;
  if (width < minBody || width > maxBody || height < 0.25 * width || height > 2 * width) {
    return null;
  }
  // The body lies left of the crossing. In a handwritten e or l it lies above.
  if (at.x - body.left < 0.6 * width) {
    return null;
  }

  // Both halves of the tail point right.
  const lead = [at, ...path.slice(0, i).reverse()];
  const leadLength = pathLength(lead);
  if (leadLength < 0.1 * width || leadLength > 6 * Math.max(width, height)) {
    return null;
  }
  const rest = [at, ...path.slice(j)];
  if (rightness(at, lead, leadLength) < 0) {
    return null;
  }
  // A quick fish turns into a loop that leaves up or down instead of right. So
  // do an a, a d and a 9, so then ask for a clear first tail and a long line.
  const out = rightness(at, rest, 0.4 * width);
  const loopy = out < 0.2;
  if (out < -0.4 || (loopy && leadLength < 0.5 * width)) {
    return null;
  }
  if (loopy && pathLength(rest) < 5 * Math.max(width, height)) {
    return null;
  }

  // The second half of the tail is as long as the first, and selects nothing.
  let n = 0;
  let k = 1;
  while (k < rest.length && n < Math.min(leadLength, width)) {
    n += Math.hypot(rest[k].x - rest[k - 1].x, rest[k].y - rest[k - 1].y);
    k++;
  }
  const selection = rest.slice(k - 1);
  return pathLength(selection) >= 0.5 * width ? selection : null;
}

// The closed outline a stroke ends with, or null: its ends are at most `tolerance`
// of its size apart. There may be a line leading up to it, as after a fish.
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

// How far p is from the line segment a-b.
function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = dx * dx + dy * dy;
  const t = l === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

// A stroke may start or end with a backwards fish: a tail from the left, across to
// the right, around the body, which may be as pointed as a triangle, and back
// across the first line to a second tail on the left. The longer tail is a line of
// any shape. Returns it, or null when there is no such fish.
export function afterBackwardsFish(points, minBody, maxBody) {
  if (points.length < 8) {
    return null;
  }
  const total = pathLength(points);
  if (total < 3 * minBody) {
    return null;
  }
  const step = Math.max(minBody / 15, total / 400);
  const path = thin(points, step);
  const crossings = [];
  for (let j = 3; j < path.length; j++) {
    for (let i = 1; i < j - 1; i++) {
      const at = crossingPoint(path[i - 1], path[i], path[j - 1], path[j]);
      if (at) {
        crossings.push({ at, i, j });
      }
    }
  }
  // Shading and scribbles cross themselves all over.
  if (crossings.length > 60) {
    return null;
  }
  for (const crossing of crossings) {
    const rest = longTail(path, crossing, minBody, maxBody);
    if (rest) {
      return rest;
    }
  }
  return null;
}

// The longer tail of the backwards fish that has this crossing in it, or null when
// the loop between its two passes and the tails that leave it do not make one.
function longTail(path, { at, i, j }, minBody, maxBody) {
  // The body is right of the crossing. It may well be drawn askew.
  const loop = [at, ...path.slice(i, j), at];
  const box = bbox(loop);
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  const size = Math.max(width, height);
  if (size < minBody || size > maxBody || width < 0.2 * size || height < 0.2 * size) {
    return null;
  }
  if (box.right - at.x < 0.7 * width) {
    return null;
  }

  // It is more or less a triangle, not as round as a handwritten loop: its two other
  // corners are the points that span the most area with the crossing, and the path
  // between the corners is fairly straight.
  let one = 1;
  let two = 1;
  let most = 0;
  const every = Math.max(1, Math.floor(loop.length / 80));
  for (let m = 1; m < loop.length - 1; m += every) {
    for (let n = m + every; n < loop.length - 1; n += every) {
      const area = Math.abs(cross(loop[m].x - at.x, loop[m].y - at.y, loop[n].x - at.x, loop[n].y - at.y));
      if (area > most) {
        most = area;
        one = m;
        two = n;
      }
    }
  }
  const tails = [[at, ...path.slice(0, i).reverse()], [at, ...path.slice(j)]];
  const [tail] = [...tails].sort((a, b) => pathLength(b) - pathLength(a));
  // Without a line after it, it is not about anything.
  if (pathLength(tail) < 1.25 * size) {
    return null;
  }
  const slack = 0.14 * pathLength(loop);
  for (const [from, to] of [[0, one], [one, two], [two, loop.length - 1]]) {
    for (let n = from; n <= to; n++) {
      if (distanceToSegment(loop[n], loop[from], loop[to]) > slack) {
        return null;
      }
    }
  }

  // The tails leave the crossing to the left, fairly straight, one up and one
  // down.
  const ends = [];
  for (const tail of tails) {
    let n = 1;
    while (n < tail.length - 1 && Math.hypot(tail[n].x - at.x, tail[n].y - at.y) < 0.3 * size) {
      n++;
    }
    const dx = tail[n].x - at.x;
    const dy = tail[n].y - at.y;
    const reach = Math.hypot(dx, dy);
    if (reach < 0.12 * size || dx > -0.1 * reach) {
      return null;
    }
    if (reach < 0.85 * pathLength(tail.slice(0, n + 1))) {
      return null;
    }
    ends.push(dy);
  }
  return ends[0] * ends[1] < 0 ? tail : null;
}

// The outline of a shape as closely spaced points, like those of a stroke.
export function shapeOutline(shape) {
  const { type, points, ellipseCenterPoint: center } = shape;
  let corners = points ?? [];
  if (center && shape.ellipseMajorAxisRadius > 0) {
    const a = shape.ellipseMajorAxisRadius;
    const b = shape.ellipseMinorAxisRadius || a;
    const cos = Math.cos(shape.ellipseAngle || 0);
    const sin = Math.sin(shape.ellipseAngle || 0);
    corners = Array.from({ length: 48 }, (_, i) => {
      const t = (i / 48) * 2 * Math.PI;
      const x = a * Math.cos(t);
      const y = b * Math.sin(t);
      return { x: center.x + x * cos - y * sin, y: center.y + x * sin + y * cos };
    });
  }
  if (corners.length < 2) {
    return corners;
  }
  const path = type === 'straightLine' ? corners : [...corners, corners[0]];
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 5));
    for (let k = 1; k <= n; k++) {
      out.push({ x: from.x + ((to.x - from.x) * k) / n, y: from.y + ((to.y - from.y) * k) / n });
    }
  }
  return out;
}
