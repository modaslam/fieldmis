// Version comparison on the device, by the same rule as the server's
// version_below (migration app_version_check): dot-separated whole numbers, a
// missing part counts as 0, and anything after the digits of a part
// ("2.0.0-beta") is ignored, so "1.2" equals "1.2.0".

function parts(v: string): number[] {
  return v.split('.').map((p) => Number(/^\d+/.exec(p)?.[0] ?? 0))
}

/** True when version a is below version b. */
export function versionBelow(a: string, b: string): boolean {
  const pa = parts(a)
  const pb = parts(b)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const va = pa[i] ?? 0
    const vb = pb[i] ?? 0
    if (va !== vb) return va < vb
  }
  return false
}
