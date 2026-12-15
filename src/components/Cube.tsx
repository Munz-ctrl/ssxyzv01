// The cube (03y3): a small black square, sized to the text around it. On a dark background it
// gets a thin light edge (the container sets --cube-edge, see styles.css). The server only ever
// sends numbers; the icon is drawn here.
export function Cube({ label }: { label?: string }) {
  return (
    <svg className="cube" viewBox="0 0 10 10" width="0.72em" height="0.72em" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <rect x="0.5" y="0.5" width="9" height="9" />
    </svg>
  );
}

// "20" followed by the cube, for prices and counts.
export function Cubes({ n }: { n: number | string }) {
  return (
    <span className="cube-n">
      {n}
      {' '}
      <Cube label="cubes" />
    </span>
  );
}
