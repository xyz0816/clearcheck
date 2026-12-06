import { useState } from "react";
import type { OhlcvPoint } from "../../shared/types";
import { formatPrice } from "../format";

interface PriceChartProps {
  points: OhlcvPoint[];
  symbol: string;
}

export function PriceChart({ points, symbol }: PriceChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length < 2) {
    return (
      <div className="chart-wrap">
        <div className="chart-header">
          <span>7-day price history ({symbol})</span>
          <span>Not enough candles yet</span>
        </div>
      </div>
    );
  }

  const closes = points.map((p) => p.close);
  const minVal = Math.min(...closes);
  const maxVal = Math.max(...closes);
  const span = maxVal - minVal || maxVal * 0.01 || 1;

  const w = 420;
  const h = 148;
  const padX = 6;
  const padY = 14;

  const coords = points.map((p, idx) => {
    const x = padX + (idx / (points.length - 1)) * (w - padX * 2);
    const y = padY + (1 - (p.close - minVal) / span) * (h - padY * 2);
    return { x, y, point: p };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${h} L${coords[0].x.toFixed(1)},${h} Z`;

  const first = points[0].close;
  const last = points[points.length - 1].close;
  const changePct = first > 0 ? ((last - first) / first) * 100 : 0;
  const strokeColor = changePct >= 0 ? "#0E6B47" : "#B42318";
  const fillColor = changePct >= 0 ? "rgba(14, 107, 71, 0.10)" : "rgba(180, 35, 24, 0.09)";

  const active = hoverIdx !== null ? coords[hoverIdx] : coords[coords.length - 1];
  const activeDate = new Date(active.point.ts * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="chart-wrap">
      <div className="chart-header tabular">
        <span>
          <strong>{formatPrice(active.point.close)}</strong> · {activeDate}
        </span>
        <span className={changePct >= 0 ? "delta-up" : "delta-down"}>
          {changePct >= 0 ? "+" : ""}
          {changePct.toFixed(2)}% (7d)
        </span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="chart-svg"
        role="img"
        aria-label={`7-day price chart for ${symbol}`}
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = (e.clientX - rect.left) / rect.width;
          const idx = Math.max(
            0,
            Math.min(points.length - 1, Math.round(relX * (points.length - 1)))
          );
          setHoverIdx(idx);
        }}
      >
        <path d={areaPath} fill={fillColor} />
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {hoverIdx !== null && (
          <line
            x1={active.x}
            y1={0}
            x2={active.x}
            y2={h}
            stroke="#94A097"
            strokeDasharray="3 3"
            strokeWidth="1"
          />
        )}
        <circle cx={active.x} cy={active.y} r="4.2" fill={strokeColor} stroke="#fff" strokeWidth="1.8" />
      </svg>

      <div className="chart-header tabular" style={{ marginTop: "0.35rem", marginBottom: 0 }}>
        <span>7d low {formatPrice(minVal)}</span>
        <span>7d high {formatPrice(maxVal)}</span>
      </div>
    </div>
  );
}
