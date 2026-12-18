'use client';

import React from 'react';

export interface ReadingPoint {
  id: string;
  temperature: number;
  humidity: number;
  recorded_at: string;
  warehouse_zone: string;
}

export function StorageChart({ readings }: { readings: ReadingPoint[] }) {
  const ordered = [...readings].slice(0, 20).reverse();
  if (ordered.length === 0) return null;

  const width = 640;
  const height = 180;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xFor = (idx: number) =>
    ordered.length === 1 ? padL + plotW / 2 : padL + (idx / (ordered.length - 1)) * plotW;

  // Temperature scale: -5..30 C, safe cold range 0..8 C
  const tMin = -5;
  const tMax = 30;
  const yTemp = (v: number) => {
    const clamped = Math.max(tMin, Math.min(tMax, v));
    return padT + plotH - ((clamped - tMin) / (tMax - tMin)) * plotH;
  };
  const safeTopY = yTemp(8);
  const safeBotY = yTemp(0);

  // Humidity scale: 0..100%, safe range 80..95%
  const yHum = (v: number) => {
    const clamped = Math.max(0, Math.min(100, v));
    return padT + plotH - (clamped / 100) * plotH;
  };

  const tempPoints = ordered.map((r, i) => `${xFor(i)},${yTemp(r.temperature)}`).join(' ');
  const humPoints = ordered.map((r, i) => `${xFor(i)},${yHum(r.humidity)}`).join(' ');

  return (
    <div className="rounded-[6px] border border-line bg-surface p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-ink">Temperature and humidity</h3>
        <div className="flex items-center gap-4 text-[13px] text-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-4 bg-brand" aria-hidden="true" />
            <span>Temperature (°C)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-4 bg-soon" aria-hidden="true" />
            <span>Humidity (%)</span>
          </span>
          <span>Shaded: 0 to 8 °C safe cold range</span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[420px] h-44"
          role="img"
          aria-label="Storage temperature and humidity readings chart"
        >
          <rect
            x={padL}
            y={safeTopY}
            width={plotW}
            height={Math.max(1, safeBotY - safeTopY)}
            fill="#F3F5F2"
          />
          <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#D8DED6" strokeWidth="1" />
          <line
            x1={padL}
            y1={padT + plotH}
            x2={padL + plotW}
            y2={padT + plotH}
            stroke="#D8DED6"
            strokeWidth="1"
          />
          <text x={4} y={yTemp(25) + 4} fontSize="11" fill="#53635A">
            25°
          </text>
          <text x={4} y={yTemp(8) + 4} fontSize="11" fill="#53635A">
            8°
          </text>
          <text x={4} y={yTemp(0) + 4} fontSize="11" fill="#53635A">
            0°
          </text>

          {ordered.length > 1 && (
            <>
              <polyline fill="none" stroke="#1B6B45" strokeWidth="2" points={tempPoints} />
              <polyline
                fill="none"
                stroke="#B26A00"
                strokeWidth="2"
                strokeDasharray="4 3"
                points={humPoints}
              />
            </>
          )}

          {ordered.map((r, i) => (
            <g key={r.id}>
              <circle cx={xFor(i)} cy={yTemp(r.temperature)} r="3" fill="#1B6B45" />
              <circle cx={xFor(i)} cy={yHum(r.humidity)} r="3" fill="#B26A00" />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
