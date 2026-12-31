/** Icons as little bitmaps, so they share the look of the rest of the app. */
function Pixels({ rows, size = 2 }: { readonly rows: readonly string[]; readonly size?: number }) {
  const width = rows[0]!.length;
  return (
    <svg width={width * size} height={rows.length * size} viewBox={`0 0 ${width} ${rows.length}`} shapeRendering="crispEdges" fill="currentColor" aria-hidden>
      {rows.flatMap((row, y) => [...row].map((cell, x) => cell === '#' && <rect key={`${x} ${y}`} x={x} y={y} width={1} height={1} />))}
    </svg>
  );
}
const LEFT = ['...#....', '..##....', '.#######', '########', '.#######', '..##....', '...#....'];
export const ArrowLeft = () => <Pixels rows={LEFT} />;
export const ArrowRight = () => <Pixels rows={LEFT.map((row) => [...row].reverse().join(''))} />;
const DOWN = ['#######', '.#####.', '..###..', '...#...'];
export const Chevron = ({ up }: { readonly up: boolean }) => <Pixels rows={up ? [...DOWN].reverse() : DOWN} />;
export const Play = () => <Pixels rows={['##....', '####..', '######', '####..', '##....']} />;
export const Check = () => <Pixels rows={['......#', '.....##', '#...##.', '##.##..', '.###...', '..#....']} />;
export const Speaker = ({ muted }: { readonly muted: boolean }) => (
  <Pixels rows={muted
    ? ['...#.......', '..##.......', '####.#...#.', '####..#.#..', '####...#...', '####..#.#..', '..##.#...#.', '...#.......']
    : ['...#....#..', '..##..#..#.', '####...#.#.', '####...#.#.', '####...#.#.', '####...#.#.', '..##..#..#.', '...#....#..']} />
);
