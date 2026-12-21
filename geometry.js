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
