import * as L from "leaflet";
import type { Geometry, MultiLineString } from "geojson";
import {
  feature as topoJsonFeature,
  mesh as topoJsonMesh
} from "topojson-client";
import type {
  BoundaryOverlay,
  ChoroplethFeature,
  ChoroplethFeatureCollection,
  ChoroplethOptions,
  DatasetConfig,
  LegendOptions,
  Range,
  TileLayerOptions
} from "./types.js";

const DEFAULT_RANGE = { min: 0, max: 100 };
const DEFAULT_START_COLOR = "rgb(255,255,255)";
const DEFAULT_END_COLOR = "rgb(151,0,5)";
const DEFAULT_STROKE_MULTIPLIER = 2;
const BASE_STROKE_WEIGHT = 0.4;
const MISSING_VALUE_STROKE_WEIGHT = 0.5;
const MIN_STROKE_ZOOM = 4;
const FULL_STROKE_ZOOM = 12;
const MIN_STROKE_SCALE = 0.08;
const DEFAULT_TOPOJSON_BASE_URL = new URL(
  /* @vite-ignore */
  "../data/topojson/",
  import.meta.url
).toString();
const MAP_SOURCE_ATTRIBUTION =
  '<a href="https://github.com/kyodo-official/japan-choropleth#地図出典" target="_blank" rel="noopener noreferrer">地図出典</a>';
const DEFAULT_TILE_LAYER: TileLayerOptions = {
  url: "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",
  attribution: "",
  maxZoom: 14
};

const tiledMaps = new WeakSet<L.Map>();
const attributedMaps = new WeakSet<L.Map>();

type BoundaryLayer = {
  layer: L.GeoJSON;
  weightMultiplier: number;
};

export async function createChoropleth<Row, Properties>(
  map: L.Map,
  rows: Row[],
  config: DatasetConfig<Row, Properties>,
  options: ChoroplethOptions<Row, Properties> = {}
): Promise<L.GeoJSON> {
  ensureAttributionControl(map, options.attributionControl);
  ensureMapSourceAttribution(map, options.attributionControl);
  ensureTileLayer(map, options.tileLayer);

  const topology = await loadJson<Record<string, unknown>>(
    resolveTopoJsonUrl(config, options)
  );
  const object = getTopologyObject(topology, config.objectName);
  const geojson = topoJsonFeature(
    topology as never,
    object as never
  ) as unknown as ChoroplethFeatureCollection<Properties>;

  const values = createValueMap(rows, config, options);
  const range = {
    min: options.min ?? DEFAULT_RANGE.min,
    max: options.max ?? DEFAULT_RANGE.max
  };
  const legend = getLegendOptions(options.legend);

  const layer = L.geoJSON(geojson, {
    style: (feature) =>
      getFeatureStyle(
        feature as ChoroplethFeature<Properties>,
        values,
        range,
        config,
        options,
        map
      ),
    onEachFeature(feature, leafletLayer) {
      bindPopup(
        map,
        leafletLayer,
        feature as ChoroplethFeature<Properties>,
        values,
        config,
        legend,
        options.popup
      );
    }
  }).addTo(map);

  const boundaryLayers = addBoundaryOverlays(map, topology, object, geojson, config);
  const refreshStrokeWeights = bindResponsiveStrokeWeights(
    map,
    layer,
    boundaryLayers,
    values,
    range,
    config,
    options
  );

  if (options.legend !== false) {
    addLegend(map, range, legend, options);
  }

  if (options.fitBounds !== false) {
    map.fitBounds(layer.getBounds().pad(0.03));
  }

  refreshStrokeWeights();

  return layer;
}

export async function loadJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export function createValueMap<Row, Properties>(
  rows: Row[],
  config: DatasetConfig<Row, Properties>,
  options: ChoroplethOptions<Row, Properties> = {}
): Map<string, number> {
  const getKey = options.getKey ?? config.getRowKey;
  const getValue = options.getValue ?? ((row: Row) => (row as { value: number }).value);

  return new Map(rows.map((row) => [getKey(row), getValue(row)]));
}

export function getDefaultColor(value: number, range: Range): string {
  return interpolateColor(value, range, DEFAULT_START_COLOR, DEFAULT_END_COLOR);
}

function resolveTopoJsonUrl<Row, Properties>(
  config: DatasetConfig<Row, Properties>,
  options: ChoroplethOptions<Row, Properties>
): string {
  if (options.topoJsonUrl) {
    return options.topoJsonUrl;
  }

  const path =
    options.prefCode && config.prefecturePath
      ? config.prefecturePath(normalizePrefCode(options.prefCode))
      : config.nationalPath;
  const base = options.topoJsonBaseUrl ?? DEFAULT_TOPOJSON_BASE_URL;
  return new URL(path, base.endsWith("/") ? base : `${base}/`).toString();
}

function normalizePrefCode(prefCode: string): string {
  return prefCode.padStart(2, "0");
}

function getTopologyObject(topology: Record<string, unknown>, objectName: string): unknown {
  const objects = topology.objects as Record<string, unknown> | undefined;
  const object = objects?.[objectName];
  if (!object) {
    throw new Error(`missing TopoJSON object: ${objectName}`);
  }
  return object;
}

function getFeatureStyle<Row, Properties>(
  feature: ChoroplethFeature<Properties>,
  values: Map<string, number>,
  range: Range,
  config: DatasetConfig<Row, Properties>,
  options: ChoroplethOptions<Row, Properties>,
  map: L.Map
): L.PathOptions {
  const value = getFeatureValue(feature, values, config);
  const color =
    value === undefined ? "#ffffff" : getColor(value, range, options);
  const multiplier = config.strokeWeightMultiplier ?? DEFAULT_STROKE_MULTIPLIER;

  return {
    color: value === undefined ? "#777777" : "#ffffff",
    weight: getStrokeWeight(map, multiplier, value === undefined),
    fillColor: color,
    fillOpacity: value === undefined ? 0 : 0.85
  };
}

function addBoundaryOverlays<Row, Properties>(
  map: L.Map,
  topology: Record<string, unknown>,
  object: unknown,
  geojson: ChoroplethFeatureCollection<Properties>,
  config: DatasetConfig<Row, Properties>
): BoundaryLayer[] {
  return getBoundaryOverlays(config).flatMap((overlay) =>
    addBoundaryOverlay(map, topology, object, geojson, overlay)
  );
}

function addBoundaryOverlay<Properties>(
  map: L.Map,
  topology: Record<string, unknown>,
  object: unknown,
  geojson: ChoroplethFeatureCollection<Properties>,
  overlay: BoundaryOverlay<Properties>
): BoundaryLayer[] {
  const layers: BoundaryLayer[] = [];
  const arcIndexes = collectBoundaryArcIndexes(object, overlay.getBoundaryKey);
  if (arcIndexes.length > 0) {
    const arcs = getTopologyArcs(topology);
    const line = topoJsonMesh({
      ...topology,
      arcs: arcIndexes.map((index) => arcs[index])
    } as never);

    const layer = L.geoJSON(line, {
      interactive: false,
      style: getBoundaryStyle(map, overlay.weightMultiplier)
    }).addTo(map);
    layers.push({ layer, weightMultiplier: overlay.weightMultiplier });
  }

  const coveredLine = collectCoveredBoundarySegments(
    geojson,
    overlay.getBoundaryKey,
    overlay.getGroupKey
  );
  if (coveredLine.coordinates.length > 0) {
    const layer = L.geoJSON(coveredLine, {
      interactive: false,
      style: getBoundaryStyle(map, overlay.weightMultiplier)
    }).addTo(map);
    layers.push({ layer, weightMultiplier: overlay.weightMultiplier });
  }

  return layers;
}

function bindResponsiveStrokeWeights<Row, Properties>(
  map: L.Map,
  layer: L.GeoJSON,
  boundaryLayers: BoundaryLayer[],
  values: Map<string, number>,
  range: Range,
  config: DatasetConfig<Row, Properties>,
  options: ChoroplethOptions<Row, Properties>
): () => void {
  const refresh = () => {
    layer.setStyle((feature) =>
      getFeatureStyle(
        feature as ChoroplethFeature<Properties>,
        values,
        range,
        config,
        options,
        map
      )
    );
    boundaryLayers.forEach((boundaryLayer) => {
      boundaryLayer.layer.setStyle(
        getBoundaryStyle(map, boundaryLayer.weightMultiplier)
      );
    });
  };

  map.on("zoomend", refresh);
  return refresh;
}

function getBoundaryStyle(map: L.Map, weightMultiplier: number): L.PathOptions {
  return {
    color: "#ffffff",
    opacity: 1,
    weight: getStrokeWeight(map, weightMultiplier)
  };
}

function getStrokeWeight(
  map: L.Map,
  multiplier: number,
  missingValue = false
): number {
  const baseWeight = missingValue
    ? MISSING_VALUE_STROKE_WEIGHT
    : BASE_STROKE_WEIGHT;
  return baseWeight * multiplier * getZoomStrokeScale(map);
}

function getZoomStrokeScale(map: L.Map): number {
  const zoom = map.getZoom();
  if (zoom <= MIN_STROKE_ZOOM) {
    return MIN_STROKE_SCALE;
  }
  if (zoom >= FULL_STROKE_ZOOM) {
    return 1;
  }

  const ratio =
    (zoom - MIN_STROKE_ZOOM) / (FULL_STROKE_ZOOM - MIN_STROKE_ZOOM);
  return MIN_STROKE_SCALE + (1 - MIN_STROKE_SCALE) * ratio;
}

function getBoundaryOverlays<Row, Properties>(
  config: DatasetConfig<Row, Properties>
): BoundaryOverlay<Properties>[] {
  return [
    ...(config.boundaryOverlay ? [config.boundaryOverlay] : []),
    ...(config.boundaryOverlays ?? [])
  ];
}

function collectBoundaryArcIndexes<Properties>(
  object: unknown,
  getBoundaryKey: (properties: Properties) => string
): number[] {
  const keysByArc = new Map<number, Set<string>>();

  visitGeometries(object, (geometry) => {
    const key = getBoundaryKey(getGeometryProperties<Properties>(geometry));
    visitArcReferences(geometry, (arc) => {
      const index = arc < 0 ? ~arc : arc;
      const keys = keysByArc.get(index) ?? new Set<string>();
      keys.add(key);
      keysByArc.set(index, keys);
    });
  });

  return [...keysByArc.entries()]
    .filter(([, keys]) => keys.size > 1)
    .map(([index]) => index);
}

function visitGeometries(
  geometry: unknown,
  callback: (geometry: unknown) => void
): void {
  const typedGeometry = geometry as { type?: string; geometries?: unknown[] };
  if (typedGeometry.type === "GeometryCollection") {
    typedGeometry.geometries?.forEach((child) =>
      visitGeometries(child, callback)
    );
    return;
  }

  callback(geometry);
}

function visitArcReferences(
  geometry: unknown,
  callback: (arc: number) => void
): void {
  const arcs = (geometry as { arcs?: unknown }).arcs;
  visitArcValue(arcs, callback);
}

function visitArcValue(value: unknown, callback: (arc: number) => void): void {
  if (typeof value === "number") {
    callback(value);
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item) => visitArcValue(item, callback));
  }
}

function getTopologyArcs(topology: Record<string, unknown>): unknown[] {
  const arcs = topology.arcs;
  if (!Array.isArray(arcs)) {
    throw new Error("missing TopoJSON arcs");
  }
  return arcs;
}

function collectCoveredBoundarySegments<Properties>(
  geojson: ChoroplethFeatureCollection<Properties>,
  getBoundaryKey: (properties: Properties) => string,
  getGroupKey: ((properties: Properties) => string) | undefined
): MultiLineString {
  if (!getGroupKey) {
    return { type: "MultiLineString", coordinates: [] };
  }

  const featureInfos = geojson.features.map((feature) => ({
    feature,
    boundaryKey: getBoundaryKey(feature.properties as Properties),
    groupKey: getGroupKey(feature.properties as Properties),
    bbox: getGeometryBounds(feature.geometry)
  }));
  const boundaryKeysByGroup = new Map<string, Set<string>>();
  featureInfos.forEach((info) => {
    const keys = boundaryKeysByGroup.get(info.groupKey) ?? new Set<string>();
    keys.add(info.boundaryKey);
    boundaryKeysByGroup.set(info.groupKey, keys);
  });
  const splitGroups = new Set(
    [...boundaryKeysByGroup.entries()]
      .filter(([, keys]) => keys.size > 1)
      .map(([key]) => key)
  );

  const segments = new Map<string, number[][]>();

  featureInfos.forEach((info) => {
    if (!splitGroups.has(info.groupKey)) {
      return;
    }

    visitGeometrySegments(info.feature.geometry, (start, end) => {
      const midpoint = [
        (start[0] + end[0]) / 2,
        (start[1] + end[1]) / 2
      ];
      const coveredByOtherBoundary = featureInfos.some((other) => {
        if (
          other.feature === info.feature ||
          other.boundaryKey === info.boundaryKey ||
          !boundsContainPoint(other.bbox, midpoint)
        ) {
          return false;
        }

        return pointCoveredByGeometry(midpoint, other.feature.geometry);
      });

      if (coveredByOtherBoundary) {
        segments.set(getSegmentKey(start, end), [start, end]);
      }
    });
  });

  return {
    type: "MultiLineString",
    coordinates: [...segments.values()]
  };
}

function getGeometryBounds(geometry: Geometry): [number, number, number, number] {
  const bounds: [number, number, number, number] = [
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY
  ];

  visitGeometryPoints(geometry, (point) => {
    bounds[0] = Math.min(bounds[0], point[0]);
    bounds[1] = Math.min(bounds[1], point[1]);
    bounds[2] = Math.max(bounds[2], point[0]);
    bounds[3] = Math.max(bounds[3], point[1]);
  });

  return bounds;
}

function visitGeometryPoints(
  geometry: Geometry,
  callback: (point: number[]) => void
): void {
  if (geometry.type === "Polygon") {
    geometry.coordinates.flat(1).forEach(callback);
  }

  if (geometry.type === "MultiPolygon") {
    geometry.coordinates.flat(2).forEach(callback);
  }
}

function boundsContainPoint(
  bounds: [number, number, number, number],
  point: number[]
): boolean {
  const tolerance = 1e-10;
  return (
    point[0] >= bounds[0] - tolerance &&
    point[0] <= bounds[2] + tolerance &&
    point[1] >= bounds[1] - tolerance &&
    point[1] <= bounds[3] + tolerance
  );
}

function visitGeometrySegments(
  geometry: Geometry,
  callback: (start: number[], end: number[]) => void
): void {
  if (geometry.type === "Polygon") {
    visitPolygonSegments(geometry.coordinates, callback);
  }

  if (geometry.type === "MultiPolygon") {
    geometry.coordinates.forEach((polygon) =>
      visitPolygonSegments(polygon, callback)
    );
  }
}

function visitPolygonSegments(
  polygon: number[][][],
  callback: (start: number[], end: number[]) => void
): void {
  polygon.forEach((ring) => {
    for (let index = 1; index < ring.length; index += 1) {
      callback(ring[index - 1], ring[index]);
    }
  });
}

function pointInGeometry(point: number[], geometry: Geometry): boolean {
  if (geometry.type === "Polygon") {
    return pointInPolygon(point, geometry.coordinates);
  }

  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.some((polygon) => pointInPolygon(point, polygon));
  }

  return false;
}

function pointCoveredByGeometry(point: number[], geometry: Geometry): boolean {
  return pointInGeometry(point, geometry) || pointOnGeometryBoundary(point, geometry);
}

function pointOnGeometryBoundary(point: number[], geometry: Geometry): boolean {
  if (geometry.type === "Polygon") {
    return pointOnPolygonBoundary(point, geometry.coordinates);
  }

  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.some((polygon) =>
      pointOnPolygonBoundary(point, polygon)
    );
  }

  return false;
}

function pointOnPolygonBoundary(
  point: number[],
  polygon: number[][][]
): boolean {
  return polygon.some((ring) => pointOnRingBoundary(point, ring));
}

function pointOnRingBoundary(point: number[], ring: number[][]): boolean {
  for (let index = 1; index < ring.length; index += 1) {
    if (pointOnSegment(point, ring[index - 1], ring[index])) {
      return true;
    }
  }

  return false;
}

function pointOnSegment(
  point: number[],
  start: number[],
  end: number[]
): boolean {
  const tolerance = 1e-9;
  const cross =
    (point[0] - start[0]) * (end[1] - start[1]) -
    (point[1] - start[1]) * (end[0] - start[0]);
  if (Math.abs(cross) > tolerance) {
    return false;
  }

  const dot =
    (point[0] - start[0]) * (end[0] - start[0]) +
    (point[1] - start[1]) * (end[1] - start[1]);
  if (dot < -tolerance) {
    return false;
  }

  const squaredLength =
    (end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2;
  return dot <= squaredLength + tolerance;
}

function pointInPolygon(point: number[], polygon: number[][][]): boolean {
  const [outerRing, ...holes] = polygon;
  if (!outerRing || !pointInRing(point, outerRing)) {
    return false;
  }

  return !holes.some((hole) => pointInRing(point, hole));
}

function pointInRing(point: number[], ring: number[][]): boolean {
  let inside = false;
  const x = point[0];
  const y = point[1];

  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const currentPoint = ring[index];
    const previousPoint = ring[previous];
    const intersects =
      currentPoint[1] > y !== previousPoint[1] > y &&
      x <
        ((previousPoint[0] - currentPoint[0]) * (y - currentPoint[1])) /
          (previousPoint[1] - currentPoint[1]) +
          currentPoint[0];

    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

function getSegmentKey(start: number[], end: number[]): string {
  const startKey = getPointKey(start);
  const endKey = getPointKey(end);
  return startKey < endKey ? `${startKey}:${endKey}` : `${endKey}:${startKey}`;
}

function getPointKey(point: number[]): string {
  return `${point[0].toFixed(8)},${point[1].toFixed(8)}`;
}

function getGeometryProperties<Properties>(geometry: unknown): Properties {
  return (geometry as { properties: Properties }).properties;
}

function getColor<Row, Properties>(
  value: number,
  range: Range,
  options: ChoroplethOptions<Row, Properties>
): string {
  if (options.color) {
    return options.color(value, range);
  }

  return interpolateColor(
    value,
    range,
    options.startColor ?? DEFAULT_START_COLOR,
    options.endColor ?? DEFAULT_END_COLOR
  );
}

function interpolateColor(
  value: number,
  range: Range,
  startColor: string,
  endColor: string
): string {
  const start = parseColor(startColor);
  const end = parseColor(endColor);
  const span = range.max - range.min;
  const ratio = span > 0 ? clamp((value - range.min) / span, 0, 1) : 0.5;
  const red = Math.round(start.red + (end.red - start.red) * ratio);
  const green = Math.round(start.green + (end.green - start.green) * ratio);
  const blue = Math.round(start.blue + (end.blue - start.blue) * ratio);

  return `rgb(${red},${green},${blue})`;
}

function parseColor(color: string): { red: number; green: number; blue: number } {
  const rgb = color.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
  if (rgb) {
    return {
      red: Number(rgb[1]),
      green: Number(rgb[2]),
      blue: Number(rgb[3])
    };
  }

  const hex = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const value =
      hex[1].length === 3
        ? hex[1].split("").map((part) => part + part).join("")
        : hex[1];
    return {
      red: Number.parseInt(value.slice(0, 2), 16),
      green: Number.parseInt(value.slice(2, 4), 16),
      blue: Number.parseInt(value.slice(4, 6), 16)
    };
  }

  throw new Error(`unsupported color: ${color}`);
}

function getFeatureValue<Row, Properties>(
  feature: ChoroplethFeature<Properties>,
  values: Map<string, number>,
  config: DatasetConfig<Row, Properties>
): number | undefined {
  return values.get(config.getFeatureKey(feature));
}

function bindPopup<Row, Properties>(
  map: L.Map,
  layer: L.Layer,
  feature: ChoroplethFeature<Properties>,
  values: Map<string, number>,
  config: DatasetConfig<Row, Properties>,
  legend: Required<Pick<LegendOptions, "title" | "unit" | "digits">> &
    LegendOptions,
  popupOption: ChoroplethOptions<Row, Properties>["popup"]
): void {
  const properties = feature.properties as Properties;
  const value = values.get(config.getFeatureKey(feature));

  if (popupOption === false) {
    return;
  }

  const content =
    popupOption?.(feature, value) ??
    createDefaultPopup(config.getPopupTitle(properties), value, legend);

  if (isTouchDevice()) {
    (layer as L.Layer & { bindPopup: (content: string) => void }).bindPopup(content);
    return;
  }

  const hoverPopup = L.popup({ autoPan: false }).setContent(content);
  layer.on("mouseover", (event) => {
    hoverPopup.setLatLng((event as L.LeafletMouseEvent).latlng).openOn(map);
  });
  layer.on("mousemove", (event) => {
    hoverPopup.setLatLng((event as L.LeafletMouseEvent).latlng);
  });
  layer.on("mouseout", () => {
    map.closePopup(hoverPopup);
  });
}

function createDefaultPopup(
  title: string,
  value: number | undefined,
  legend: Required<Pick<LegendOptions, "title" | "unit" | "digits">> &
    LegendOptions
): string {
  return `
    <strong>${escapeHtml(title)}</strong><br>
    <span style="white-space:pre">${escapeHtml(legend.title)}\t${escapeHtml(
      value === undefined ? "-" : formatValue(value, legend)
    )}</span>
  `;
}

function getLegendOptions(
  legend: ChoroplethOptions<unknown, unknown>["legend"]
): Required<Pick<LegendOptions, "title" | "unit" | "digits" | "position">> &
  LegendOptions {
  const options = typeof legend === "object" ? legend : {};
  return {
    title: options.title ?? "値",
    unit: options.unit ?? "",
    digits: options.digits ?? 0,
    position: options.position ?? "bottomright",
    values: options.values,
    format: options.format
  };
}

function addLegend<Row, Properties>(
  map: L.Map,
  range: Range,
  legend: Required<Pick<LegendOptions, "title" | "unit" | "digits" | "position">> &
    LegendOptions,
  options: ChoroplethOptions<Row, Properties>
): void {
  const control = new L.Control({ position: legend.position });

  control.onAdd = () => {
    const div = L.DomUtil.create("div");
    const values = legend.values ?? getDefaultLegendValues(range);

    div.style.padding = "8px";
    div.style.background = "white";
    div.style.fontSize = "12px";
    div.style.lineHeight = "1.6";
    div.innerHTML = `<strong>${escapeHtml(legend.title)}</strong>${values
      .map((value) => {
        const color = getColor(value, range, options);
        return `<div><span style="display:inline-block;width:14px;height:14px;margin-right:6px;vertical-align:middle;background:${color}"></span>${escapeHtml(
          formatValue(value, legend)
        )}</div>`;
      })
      .join("")}`;

    return div;
  };

  control.addTo(map);
}

function getDefaultLegendValues(range: Range): number[] {
  if (range.min === 0 && range.max === 100) {
    return [0, 25, 50, 75, 100];
  }

  return [0, 0.25, 0.5, 0.75, 1].map(
    (ratio) => range.min + (range.max - range.min) * ratio
  );
}

function formatValue(
  value: number,
  legend: Required<Pick<LegendOptions, "unit" | "digits">> & LegendOptions
): string {
  if (legend.format) {
    return legend.format(value);
  }

  return `${value.toFixed(legend.digits)}${legend.unit}`;
}

function ensureTileLayer(
  map: L.Map,
  tileLayer: ChoroplethOptions<unknown, unknown>["tileLayer"]
): void {
  if (tileLayer === false || tiledMaps.has(map)) {
    return;
  }

  const options = tileLayer ?? DEFAULT_TILE_LAYER;
  L.tileLayer(options.url, options).addTo(map);
  tiledMaps.add(map);
}

function ensureAttributionControl(map: L.Map, enabled = true): void {
  const mapWithAttribution = map as L.Map & {
    attributionControl?: L.Control.Attribution;
  };

  if (enabled === false && mapWithAttribution.attributionControl) {
    map.removeControl(mapWithAttribution.attributionControl);
  }
}

function ensureMapSourceAttribution(map: L.Map, enabled = true): void {
  const mapWithAttribution = map as L.Map & {
    attributionControl?: L.Control.Attribution;
  };

  if (enabled === false || attributedMaps.has(map)) {
    return;
  }

  if (!mapWithAttribution.attributionControl) {
    mapWithAttribution.attributionControl = L.control.attribution().addTo(map);
  }

  mapWithAttribution.attributionControl.addAttribution(MAP_SOURCE_ATTRIBUTION);
  attributedMaps.add(map);
}

function isTouchDevice(): boolean {
  return (
    typeof window !== "undefined" &&
    (window.matchMedia?.("(hover: none)").matches ||
      navigator.maxTouchPoints > 0)
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function escapeHtml(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
