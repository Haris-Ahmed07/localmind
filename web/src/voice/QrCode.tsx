import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

const QUIET_ZONE = 4;

/** A QR code as SVG. It is drawn on a white tile, so a phone camera reads it in the dark theme too. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const cells = useMemo(() => {
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    const size = code.getModuleCount();
    const dark: Array<[number, number]> = [];
    for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) if (code.isDark(row, col)) dark.push([row, col]);
    return { size, dark };
  }, [text]);
  const total = cells.size + QUIET_ZONE * 2;
  return (
    <svg viewBox={`0 0 ${total} ${total}`} role="img" aria-label={label} className="size-44 rounded-md bg-white" shapeRendering="crispEdges">
      {cells.dark.map(([row, col]) => <rect key={`${row}-${col}`} x={col + QUIET_ZONE} y={row + QUIET_ZONE} width={1} height={1} fill="#000" />)}
    </svg>
  );
}
