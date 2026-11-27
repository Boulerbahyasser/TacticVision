/**
 * Minimal planar homography utilities (normalised DLT), used client-side for the
 * live calibration preview. The backend recomputes the homography with OpenCV (RANSAC)
 * and is the authority for the analysis.
 */

export type Mat3 = [number, number, number, number, number, number, number, number, number];
export type Pt = [number, number];

export function applyHomography(H: Mat3, [x, y]: Pt): Pt | null {
  const w = H[6] * x + H[7] * y + H[8];
  if (Math.abs(w) < 1e-12) return null;
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

export function invert3(m: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) return null;
  const inv: Mat3 = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d];
  return inv.map((v) => v / det) as Mat3;
}

function normalization(pts: Pt[]): { T: Mat3; out: Pt[] } {
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n;
  const my = pts.reduce((s, p) => s + p[1], 0) / n;
  const meanDist = pts.reduce((s, p) => s + Math.hypot(p[0] - mx, p[1] - my), 0) / n || 1;
  const s = Math.SQRT2 / meanDist;
  return { T: [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1], out: pts.map((p) => [(p[0] - mx) * s, (p[1] - my) * s] as Pt) };
}

function mul(a: Mat3, b: Mat3): Mat3 {
  const r = new Array(9).fill(0) as Mat3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
}

/** Solve the symmetric positive system M x = v by Gaussian elimination with partial pivoting. */
function solve(M: number[][], v: number[]): number[] | null {
  const n = v.length;
  const A = M.map((row, i) => [...row, v[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return null;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}

/**
 * Least-squares homography mapping src -> dst (h33 fixed to 1) from >= 4 correspondences.
 * Returns null for degenerate configurations (e.g. 3 collinear points).
 */
export function computeHomography(src: Pt[], dst: Pt[]): Mat3 | null {
  if (src.length !== dst.length || src.length < 4) return null;
  const ns = normalization(src);
  const nd = normalization(dst);
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const Atb = new Array(8).fill(0);
  for (let k = 0; k < src.length; k++) {
    const [x, y] = ns.out[k];
    const [u, v] = nd.out[k];
    const rows: [number[], number][] = [
      [[x, y, 1, 0, 0, 0, -u * x, -u * y], u],
      [[0, 0, 0, x, y, 1, -v * x, -v * y], v],
    ];
    for (const [r, b] of rows) {
      for (let i = 0; i < 8; i++) {
        Atb[i] += r[i] * b;
        for (let j = 0; j < 8; j++) AtA[i][j] += r[i] * r[j];
      }
    }
  }
  const h = solve(AtA, Atb);
  if (!h || h.some((v) => !Number.isFinite(v))) return null;
  const Hn: Mat3 = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  const TdInv = invert3(nd.T);
  if (!TdInv) return null;
  const H = mul(mul(TdInv, Hn), ns.T);
  const s = H[8];
  if (Math.abs(s) < 1e-12) return null;
  return H.map((v) => v / s) as Mat3;
}

/** Mean Euclidean error (in dst units) of mapping src through H. */
export function meanReprojectionError(H: Mat3, src: Pt[], dst: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    const p = applyHomography(H, src[i]);
    if (!p) return Infinity;
    sum += Math.hypot(p[0] - dst[i][0], p[1] - dst[i][1]);
  }
  return sum / src.length;
}
