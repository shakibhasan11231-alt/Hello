import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { InstallEvent, PublishedApp } from '../types';

interface BucketPoint {
  key: string;
  label: string;
  fullDate: string;
  installs: number;
  updates: number;
  total: number;
}

interface DownloadTrendChartProps {
  events: InstallEvent[];
  apps: PublishedApp[];
  selectedAppId: string;
  onSelectAppId: (id: string) => void;
  loading: boolean;
}

function formatDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getWeekStart(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay();
  const diff = (day + 6) % 7; // Monday start
  d.setUTCDate(d.getUTCDate() - diff);
  return d;
}

export function DownloadTrendChart({
  events,
  apps,
  selectedAppId,
  onSelectAppId,
  loading,
}: DownloadTrendChartProps) {
  const [granularity, setGranularity] = useState<'daily' | 'weekly'>('daily');
  const [hovered, setHovered] = useState<{
    point: BucketPoint;
    x: number;
    y: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(720);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const next = Math.max(300, Math.floor(entries[0]?.contentRect.width || 720));
      setWidth(next);
    });
    ro.observe(el);
    setWidth(Math.max(300, Math.floor(el.clientWidth || 720)));
    return () => ro.disconnect();
  }, []);

  const filteredEvents = useMemo(() => {
    if (selectedAppId === 'all') return events;
    return events.filter((e) => e.appId === selectedAppId);
  }, [events, selectedAppId]);

  const series: BucketPoint[] = useMemo(() => {
    const today = new Date();
    const map = new Map<string, BucketPoint>();

    if (granularity === 'daily') {
      for (let i = 13; i >= 0; i--) {
        const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
        const key = formatDayKey(d);
        map.set(key, {
          key,
          label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
          fullDate: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
          installs: 0,
          updates: 0,
          total: 0,
        });
      }
      filteredEvents.forEach((ev) => {
        const bucket = map.get(ev.dayKey);
        if (!bucket) return;
        if (ev.kind === 'update') bucket.updates += 1;
        else bucket.installs += 1;
        bucket.total = bucket.installs + bucket.updates;
      });
    } else {
      const currentWeek = getWeekStart(today);
      for (let i = 11; i >= 0; i--) {
        const ws = new Date(currentWeek);
        ws.setUTCDate(currentWeek.getUTCDate() - i * 7);
        const key = formatDayKey(ws);
        map.set(key, {
          key,
          label: ws.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
          fullDate: `Week of ${ws.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`,
          installs: 0,
          updates: 0,
          total: 0,
        });
      }
      filteredEvents.forEach((ev) => {
        const parsed = new Date(`${ev.dayKey}T00:00:00Z`);
        if (Number.isNaN(parsed.getTime())) return;
        const wkKey = formatDayKey(getWeekStart(parsed));
        const bucket = map.get(wkKey);
        if (!bucket) return;
        if (ev.kind === 'update') bucket.updates += 1;
        else bucket.installs += 1;
        bucket.total = bucket.installs + bucket.updates;
      });
    }

    return Array.from(map.values());
  }, [filteredEvents, granularity]);

  const totalInstallsInWindow = series.reduce((s, p) => s + p.installs, 0);
  const totalUpdatesInWindow = series.reduce((s, p) => s + p.updates, 0);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const height = 270;
    const margin = { top: 20, right: 20, bottom: 38, left: 44 };
    const innerW = Math.max(180, width - margin.left - margin.right);
    const innerH = height - margin.top - margin.bottom;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);

    const defs = svg.append('defs');
    const grad = defs
      .append('linearGradient')
      .attr('id', 'playnova-installs-grad')
      .attr('x1', '0')
      .attr('y1', '0')
      .attr('x2', '0')
      .attr('y2', '1');
    grad.append('stop').attr('offset', '0%').attr('stop-color', '#10b981').attr('stop-opacity', 0.34);
    grad.append('stop').attr('offset', '100%').attr('stop-color', '#10b981').attr('stop-opacity', 0.02);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const x = d3
      .scalePoint<string>()
      .domain(series.map((d) => d.key))
      .range([0, innerW])
      .padding(0.25);

    const maxVal = d3.max(series, (d) => Math.max(d.total, d.installs, d.updates)) || 0;
    const yMax = Math.max(4, Math.ceil(maxVal * 1.25));
    const y = d3.scaleLinear().domain([0, yMax]).nice(4).range([innerH, 0]);

    // Grid lines
    g.append('g')
      .call(
        d3
          .axisLeft(y)
          .ticks(4)
          .tickFormat((d) => `${Number(d)}`)
          .tickSize(-innerW)
      )
      .call((axis) => axis.select('.domain').remove())
      .call((axis) =>
        axis
          .selectAll('.tick line')
          .attr('stroke', 'currentColor')
          .attr('stroke-opacity', 0.12)
          .attr('stroke-dasharray', '3,3')
      )
      .call((axis) =>
        axis
          .selectAll('.tick text')
          .attr('fill', 'currentColor')
          .attr('opacity', 0.65)
          .attr('font-size', 11)
          .attr('font-family', 'JetBrains Mono, monospace')
      );

    // X Axis (skip every other label on narrow viewports)
    const tickEvery = width < 520 ? 3 : width < 760 ? 2 : 1;
    const xTicks = series.filter((_, idx) => idx % tickEvery === 0 || idx === series.length - 1).map((d) => d.key);

    g.append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(
        d3
          .axisBottom(x)
          .tickValues(xTicks)
          .tickFormat((key) => series.find((d) => d.key === key)?.label || '')
          .tickSizeOuter(0)
      )
      .call((axis) => axis.select('.domain').attr('stroke', 'currentColor').attr('stroke-opacity', 0.2))
      .call((axis) => axis.selectAll('.tick line').remove())
      .call((axis) =>
        axis
          .selectAll('.tick text')
          .attr('fill', 'currentColor')
          .attr('opacity', 0.68)
          .attr('font-size', 10)
          .attr('dy', '1.2em')
      );

    // Area for Installs
    const areaInstalls = d3
      .area<BucketPoint>()
      .x((d) => x(d.key) ?? 0)
      .y0(innerH)
      .y1((d) => y(d.installs))
      .curve(d3.curveMonotoneX);

    g.append('path').datum(series).attr('fill', 'url(#playnova-installs-grad)').attr('d', areaInstalls);

    // Line for Installs
    const lineInstalls = d3
      .line<BucketPoint>()
      .x((d) => x(d.key) ?? 0)
      .y((d) => y(d.installs))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(series)
      .attr('fill', 'none')
      .attr('stroke', '#10b981')
      .attr('stroke-width', 2.5)
      .attr('d', lineInstalls);

    // Dashed Line for Updates
    const lineUpdates = d3
      .line<BucketPoint>()
      .x((d) => x(d.key) ?? 0)
      .y((d) => y(d.updates))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(series)
      .attr('fill', 'none')
      .attr('stroke', '#0ea5e9')
      .attr('stroke-width', 2)
      .attr('stroke-dasharray', '5,4')
      .attr('d', lineUpdates);

    // Dots
    g.selectAll('.dot-install')
      .data(series)
      .enter()
      .append('circle')
      .attr('cx', (d) => x(d.key) ?? 0)
      .attr('cy', (d) => y(d.installs))
      .attr('r', 3.2)
      .attr('fill', '#10b981');

    g.selectAll('.dot-update')
      .data(series)
      .enter()
      .append('circle')
      .attr('cx', (d) => x(d.key) ?? 0)
      .attr('cy', (d) => y(d.updates))
      .attr('r', 2.6)
      .attr('fill', '#0ea5e9');

    // Interactive Hover Hit Targets
    const bandW = innerW / Math.max(1, series.length);
    g.selectAll('.hover-band')
      .data(series)
      .enter()
      .append('rect')
      .attr('x', (d) => (x(d.key) ?? 0) - bandW / 2)
      .attr('y', 0)
      .attr('width', bandW)
      .attr('height', innerH)
      .attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('mouseenter', function (_event, d) {
        const cx = (x(d.key) ?? 0) + margin.left;
        const cy = y(Math.max(d.installs, d.updates)) + margin.top;
        setHovered({ point: d, x: cx, y: cy });
      })
      .on('mouseleave', () => setHovered(null));
  }, [series, width]);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Download &amp; update trends
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
            {totalInstallsInWindow} {totalInstallsInWindow === 1 ? 'install' : 'installs'} · {totalUpdatesInWindow} {totalUpdatesInWindow === 1 ? 'update' : 'updates'} in the selected {granularity === 'daily' ? '14-day' : '12-week'} window
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedAppId}
            onChange={(e) => onSelectAppId(e.target.value)}
            aria-label="Filter chart by app"
            className="h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-medium text-slate-900 dark:text-slate-100"
          >
            <option value="all">All my apps</option>
            {apps.map((a) => (
              <option key={a.appId} value={a.appId}>
                {a.appName}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-transparent dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => setGranularity('daily')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                granularity === 'daily'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Daily
            </button>
            <button
              type="button"
              onClick={() => setGranularity('weekly')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                granularity === 'weekly'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Weekly
            </button>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-5 text-xs text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-2">
          <span className="w-4 h-0.5 bg-emerald-500 inline-block" />
          New installs
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-4 h-0.5 border-t-2 border-dashed border-sky-500 inline-block" />
          App updates
        </span>
      </div>

      {/* Chart Canvas */}
      <div ref={containerRef} className="relative w-full text-slate-700 dark:text-slate-300">
        {loading ? (
          <div className="h-[270px] rounded-lg bg-slate-100 dark:bg-slate-800/50 animate-pulse" />
        ) : (
          <>
            <svg ref={svgRef} className="block w-full overflow-visible" />
            {hovered && (
              <div
                style={{
                  left: Math.min(Math.max(8, hovered.x - 76), Math.max(8, width - 172)),
                  top: Math.max(0, hovered.y - 78),
                }}
                className="pointer-events-none absolute z-10 w-40 rounded-lg bg-slate-900 dark:bg-slate-950 border border-slate-700 dark:border-slate-500 text-white px-3 py-2 shadow-lg text-xs space-y-1"
              >
                <div className="font-semibold text-slate-200 truncate">{hovered.point.fullDate}</div>
                <div className="flex justify-between tabular-nums">
                  <span className="text-emerald-400">Installs</span>
                  <span className="font-mono">{hovered.point.installs}</span>
                </div>
                <div className="flex justify-between tabular-nums">
                  <span className="text-sky-400">Updates</span>
                  <span className="font-mono">{hovered.point.updates}</span>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
