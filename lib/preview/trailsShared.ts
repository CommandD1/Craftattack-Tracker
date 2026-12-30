/** Punkte einer Trampelpfad-Linie (lib/preview/trails.ts, TrailLayer.lines) in Zellen; auch im Browser nutzbar */
export function linePoints(l: number[]): [number, number][] {
  const out: [number, number][] = [];
  let x = l[1], z = l[2];
  out.push([x / 2, z / 2]);
  for (let i = 3; i < l.length; i += 2) {
    x += l[i];
    z += l[i + 1];
    out.push([x / 2, z / 2]);
  }
  return out;
}
