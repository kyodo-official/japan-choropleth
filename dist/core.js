import * as L from "leaflet";
import { feature as topoJsonFeature, mesh as topoJsonMesh } from "topojson-client";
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
"../data/topojson/", import.meta.url).toString();
const MAP_SOURCE_ATTRIBUTION = '<a href="https://github.com/kyodo-official/japan-choropleth#地図出典" target="_blank" rel="noopener noreferrer">地図出典</a>';
const DEFAULT_TILE_LAYER = {
    url: "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",
    attribution: "",
    maxZoom: 14
};
const tiledMaps = new WeakSet();
const attributedMaps = new WeakSet();
export async function createChoropleth(map, rows, config, options = {}) {
    ensureAttributionControl(map, options.attributionControl);
    ensureMapSourceAttribution(map, options.attributionControl);
    ensureTileLayer(map, options.tileLayer);
    const topology = await loadJson(resolveTopoJsonUrl(config, options));
    const object = getTopologyObject(topology, config.objectName);
    const geojson = topoJsonFeature(topology, object);
    const values = createValueMap(rows, config, options);
    const range = {
        min: options.min ?? DEFAULT_RANGE.min,
        max: options.max ?? DEFAULT_RANGE.max
    };
    const legend = getLegendOptions(options.legend);
    const layer = L.geoJSON(geojson, {
        style: (feature) => getFeatureStyle(feature, values, range, config, options, map),
        onEachFeature(feature, leafletLayer) {
            bindPopup(map, leafletLayer, feature, values, config, legend, options.popup);
        }
    }).addTo(map);
    const boundaryLayers = addBoundaryOverlays(map, topology, object, geojson, config);
    const refreshStrokeWeights = bindResponsiveStrokeWeights(map, layer, boundaryLayers, values, range, config, options);
    if (options.legend !== false) {
        addLegend(map, range, legend, options);
    }
    if (options.fitBounds !== false) {
        map.fitBounds(layer.getBounds().pad(0.03));
    }
    refreshStrokeWeights();
    return layer;
}
export async function loadJson(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`${url}: HTTP ${response.status}`);
    }
    return response.json();
}
export function createValueMap(rows, config, options = {}) {
    const getKey = options.getKey ?? config.getRowKey;
    const getValue = options.getValue ?? ((row) => row.value);
    return new Map(rows.map((row) => [getKey(row), getValue(row)]));
}
export function getDefaultColor(value, range) {
    return interpolateColor(value, range, DEFAULT_START_COLOR, DEFAULT_END_COLOR);
}
function resolveTopoJsonUrl(config, options) {
    if (options.topoJsonUrl) {
        return options.topoJsonUrl;
    }
    const path = options.prefCode && config.prefecturePath
        ? config.prefecturePath(normalizePrefCode(options.prefCode))
        : config.nationalPath;
    const base = options.topoJsonBaseUrl ?? DEFAULT_TOPOJSON_BASE_URL;
    return new URL(path, base.endsWith("/") ? base : `${base}/`).toString();
}
function normalizePrefCode(prefCode) {
    return prefCode.padStart(2, "0");
}
function getTopologyObject(topology, objectName) {
    const objects = topology.objects;
    const object = objects?.[objectName];
    if (!object) {
        throw new Error(`missing TopoJSON object: ${objectName}`);
    }
    return object;
}
function getFeatureStyle(feature, values, range, config, options, map) {
    const value = getFeatureValue(feature, values, config);
    const color = value === undefined ? "#ffffff" : getColor(value, range, options);
    const multiplier = config.strokeWeightMultiplier ?? DEFAULT_STROKE_MULTIPLIER;
    return {
        color: value === undefined ? "#777777" : "#ffffff",
        weight: getStrokeWeight(map, multiplier, value === undefined),
        fillColor: color,
        fillOpacity: value === undefined ? 0 : 0.85
    };
}
function addBoundaryOverlays(map, topology, object, geojson, config) {
    return getBoundaryOverlays(config).flatMap((overlay) => addBoundaryOverlay(map, topology, object, geojson, overlay));
}
function addBoundaryOverlay(map, topology, object, geojson, overlay) {
    const layers = [];
    const arcIndexes = collectBoundaryArcIndexes(object, overlay.getBoundaryKey);
    if (arcIndexes.length > 0) {
        const arcs = getTopologyArcs(topology);
        const line = topoJsonMesh({
            ...topology,
            arcs: arcIndexes.map((index) => arcs[index])
        });
        const layer = L.geoJSON(line, {
            interactive: false,
            style: getBoundaryStyle(map, overlay.weightMultiplier)
        }).addTo(map);
        layers.push({ layer, weightMultiplier: overlay.weightMultiplier });
    }
    const coveredLine = collectCoveredBoundarySegments(geojson, overlay.getBoundaryKey, overlay.getGroupKey);
    if (coveredLine.coordinates.length > 0) {
        const layer = L.geoJSON(coveredLine, {
            interactive: false,
            style: getBoundaryStyle(map, overlay.weightMultiplier)
        }).addTo(map);
        layers.push({ layer, weightMultiplier: overlay.weightMultiplier });
    }
    return layers;
}
function bindResponsiveStrokeWeights(map, layer, boundaryLayers, values, range, config, options) {
    const refresh = () => {
        layer.setStyle((feature) => getFeatureStyle(feature, values, range, config, options, map));
        boundaryLayers.forEach((boundaryLayer) => {
            boundaryLayer.layer.setStyle(getBoundaryStyle(map, boundaryLayer.weightMultiplier));
        });
    };
    map.on("zoomend", refresh);
    return refresh;
}
function getBoundaryStyle(map, weightMultiplier) {
    return {
        color: "#ffffff",
        opacity: 1,
        weight: getStrokeWeight(map, weightMultiplier)
    };
}
function getStrokeWeight(map, multiplier, missingValue = false) {
    const baseWeight = missingValue
        ? MISSING_VALUE_STROKE_WEIGHT
        : BASE_STROKE_WEIGHT;
    return baseWeight * multiplier * getZoomStrokeScale(map);
}
function getZoomStrokeScale(map) {
    const zoom = map.getZoom();
    if (zoom <= MIN_STROKE_ZOOM) {
        return MIN_STROKE_SCALE;
    }
    if (zoom >= FULL_STROKE_ZOOM) {
        return 1;
    }
    const ratio = (zoom - MIN_STROKE_ZOOM) / (FULL_STROKE_ZOOM - MIN_STROKE_ZOOM);
    return MIN_STROKE_SCALE + (1 - MIN_STROKE_SCALE) * ratio;
}
function getBoundaryOverlays(config) {
    return [
        ...(config.boundaryOverlay ? [config.boundaryOverlay] : []),
        ...(config.boundaryOverlays ?? [])
    ];
}
function collectBoundaryArcIndexes(object, getBoundaryKey) {
    const keysByArc = new Map();
    visitGeometries(object, (geometry) => {
        const key = getBoundaryKey(getGeometryProperties(geometry));
        visitArcReferences(geometry, (arc) => {
            const index = arc < 0 ? ~arc : arc;
            const keys = keysByArc.get(index) ?? new Set();
            keys.add(key);
            keysByArc.set(index, keys);
        });
    });
    return [...keysByArc.entries()]
        .filter(([, keys]) => keys.size > 1)
        .map(([index]) => index);
}
function visitGeometries(geometry, callback) {
    const typedGeometry = geometry;
    if (typedGeometry.type === "GeometryCollection") {
        typedGeometry.geometries?.forEach((child) => visitGeometries(child, callback));
        return;
    }
    callback(geometry);
}
function visitArcReferences(geometry, callback) {
    const arcs = geometry.arcs;
    visitArcValue(arcs, callback);
}
function visitArcValue(value, callback) {
    if (typeof value === "number") {
        callback(value);
        return;
    }
    if (Array.isArray(value)) {
        value.forEach((item) => visitArcValue(item, callback));
    }
}
function getTopologyArcs(topology) {
    const arcs = topology.arcs;
    if (!Array.isArray(arcs)) {
        throw new Error("missing TopoJSON arcs");
    }
    return arcs;
}
function collectCoveredBoundarySegments(geojson, getBoundaryKey, getGroupKey) {
    if (!getGroupKey) {
        return { type: "MultiLineString", coordinates: [] };
    }
    const featureInfos = geojson.features.map((feature) => ({
        feature,
        boundaryKey: getBoundaryKey(feature.properties),
        groupKey: getGroupKey(feature.properties),
        bbox: getGeometryBounds(feature.geometry)
    }));
    const boundaryKeysByGroup = new Map();
    featureInfos.forEach((info) => {
        const keys = boundaryKeysByGroup.get(info.groupKey) ?? new Set();
        keys.add(info.boundaryKey);
        boundaryKeysByGroup.set(info.groupKey, keys);
    });
    const splitGroups = new Set([...boundaryKeysByGroup.entries()]
        .filter(([, keys]) => keys.size > 1)
        .map(([key]) => key));
    const segments = new Map();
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
                if (other.feature === info.feature ||
                    other.boundaryKey === info.boundaryKey ||
                    !boundsContainPoint(other.bbox, midpoint)) {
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
function getGeometryBounds(geometry) {
    const bounds = [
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
function visitGeometryPoints(geometry, callback) {
    if (geometry.type === "Polygon") {
        geometry.coordinates.flat(1).forEach(callback);
    }
    if (geometry.type === "MultiPolygon") {
        geometry.coordinates.flat(2).forEach(callback);
    }
}
function boundsContainPoint(bounds, point) {
    const tolerance = 1e-10;
    return (point[0] >= bounds[0] - tolerance &&
        point[0] <= bounds[2] + tolerance &&
        point[1] >= bounds[1] - tolerance &&
        point[1] <= bounds[3] + tolerance);
}
function visitGeometrySegments(geometry, callback) {
    if (geometry.type === "Polygon") {
        visitPolygonSegments(geometry.coordinates, callback);
    }
    if (geometry.type === "MultiPolygon") {
        geometry.coordinates.forEach((polygon) => visitPolygonSegments(polygon, callback));
    }
}
function visitPolygonSegments(polygon, callback) {
    polygon.forEach((ring) => {
        for (let index = 1; index < ring.length; index += 1) {
            callback(ring[index - 1], ring[index]);
        }
    });
}
function pointInGeometry(point, geometry) {
    if (geometry.type === "Polygon") {
        return pointInPolygon(point, geometry.coordinates);
    }
    if (geometry.type === "MultiPolygon") {
        return geometry.coordinates.some((polygon) => pointInPolygon(point, polygon));
    }
    return false;
}
function pointCoveredByGeometry(point, geometry) {
    return pointInGeometry(point, geometry) || pointOnGeometryBoundary(point, geometry);
}
function pointOnGeometryBoundary(point, geometry) {
    if (geometry.type === "Polygon") {
        return pointOnPolygonBoundary(point, geometry.coordinates);
    }
    if (geometry.type === "MultiPolygon") {
        return geometry.coordinates.some((polygon) => pointOnPolygonBoundary(point, polygon));
    }
    return false;
}
function pointOnPolygonBoundary(point, polygon) {
    return polygon.some((ring) => pointOnRingBoundary(point, ring));
}
function pointOnRingBoundary(point, ring) {
    for (let index = 1; index < ring.length; index += 1) {
        if (pointOnSegment(point, ring[index - 1], ring[index])) {
            return true;
        }
    }
    return false;
}
function pointOnSegment(point, start, end) {
    const tolerance = 1e-9;
    const cross = (point[0] - start[0]) * (end[1] - start[1]) -
        (point[1] - start[1]) * (end[0] - start[0]);
    if (Math.abs(cross) > tolerance) {
        return false;
    }
    const dot = (point[0] - start[0]) * (end[0] - start[0]) +
        (point[1] - start[1]) * (end[1] - start[1]);
    if (dot < -tolerance) {
        return false;
    }
    const squaredLength = (end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2;
    return dot <= squaredLength + tolerance;
}
function pointInPolygon(point, polygon) {
    const [outerRing, ...holes] = polygon;
    if (!outerRing || !pointInRing(point, outerRing)) {
        return false;
    }
    return !holes.some((hole) => pointInRing(point, hole));
}
function pointInRing(point, ring) {
    let inside = false;
    const x = point[0];
    const y = point[1];
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
        const currentPoint = ring[index];
        const previousPoint = ring[previous];
        const intersects = currentPoint[1] > y !== previousPoint[1] > y &&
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
function getSegmentKey(start, end) {
    const startKey = getPointKey(start);
    const endKey = getPointKey(end);
    return startKey < endKey ? `${startKey}:${endKey}` : `${endKey}:${startKey}`;
}
function getPointKey(point) {
    return `${point[0].toFixed(8)},${point[1].toFixed(8)}`;
}
function getGeometryProperties(geometry) {
    return geometry.properties;
}
function getColor(value, range, options) {
    if (options.color) {
        return options.color(value, range);
    }
    return interpolateColor(value, range, options.startColor ?? DEFAULT_START_COLOR, options.endColor ?? DEFAULT_END_COLOR);
}
function interpolateColor(value, range, startColor, endColor) {
    const start = parseColor(startColor);
    const end = parseColor(endColor);
    const span = range.max - range.min;
    const ratio = span > 0 ? clamp((value - range.min) / span, 0, 1) : 0.5;
    const red = Math.round(start.red + (end.red - start.red) * ratio);
    const green = Math.round(start.green + (end.green - start.green) * ratio);
    const blue = Math.round(start.blue + (end.blue - start.blue) * ratio);
    return `rgb(${red},${green},${blue})`;
}
function parseColor(color) {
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
        const value = hex[1].length === 3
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
function getFeatureValue(feature, values, config) {
    return values.get(config.getFeatureKey(feature));
}
function bindPopup(map, layer, feature, values, config, legend, popupOption) {
    const properties = feature.properties;
    const value = values.get(config.getFeatureKey(feature));
    if (popupOption === false) {
        return;
    }
    const content = popupOption?.(feature, value) ??
        createDefaultPopup(config.getPopupTitle(properties), value, legend);
    if (isTouchDevice()) {
        layer.bindPopup(content);
        return;
    }
    const hoverPopup = L.popup({ autoPan: false }).setContent(content);
    layer.on("mouseover", (event) => {
        hoverPopup.setLatLng(event.latlng).openOn(map);
    });
    layer.on("mousemove", (event) => {
        hoverPopup.setLatLng(event.latlng);
    });
    layer.on("mouseout", () => {
        map.closePopup(hoverPopup);
    });
}
function createDefaultPopup(title, value, legend) {
    return `
    <strong>${escapeHtml(title)}</strong><br>
    <span style="white-space:pre">${escapeHtml(legend.title)}\t${escapeHtml(value === undefined ? "-" : formatValue(value, legend))}</span>
  `;
}
function getLegendOptions(legend) {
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
function addLegend(map, range, legend, options) {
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
            return `<div><span style="display:inline-block;width:14px;height:14px;margin-right:6px;vertical-align:middle;background:${color}"></span>${escapeHtml(formatValue(value, legend))}</div>`;
        })
            .join("")}`;
        return div;
    };
    control.addTo(map);
}
function getDefaultLegendValues(range) {
    if (range.min === 0 && range.max === 100) {
        return [0, 25, 50, 75, 100];
    }
    return [0, 0.25, 0.5, 0.75, 1].map((ratio) => range.min + (range.max - range.min) * ratio);
}
function formatValue(value, legend) {
    if (legend.format) {
        return legend.format(value);
    }
    return `${value.toFixed(legend.digits)}${legend.unit}`;
}
function ensureTileLayer(map, tileLayer) {
    if (tileLayer === false || tiledMaps.has(map)) {
        return;
    }
    const options = tileLayer ?? DEFAULT_TILE_LAYER;
    L.tileLayer(options.url, options).addTo(map);
    tiledMaps.add(map);
}
function ensureAttributionControl(map, enabled = true) {
    const mapWithAttribution = map;
    if (enabled === false && mapWithAttribution.attributionControl) {
        map.removeControl(mapWithAttribution.attributionControl);
    }
}
function ensureMapSourceAttribution(map, enabled = true) {
    const mapWithAttribution = map;
    if (enabled === false || attributedMaps.has(map)) {
        return;
    }
    if (!mapWithAttribution.attributionControl) {
        mapWithAttribution.attributionControl = L.control.attribution().addTo(map);
    }
    mapWithAttribution.attributionControl.addAttribution(MAP_SOURCE_ATTRIBUTION);
    attributedMaps.add(map);
}
function isTouchDevice() {
    return (typeof window !== "undefined" &&
        (window.matchMedia?.("(hover: none)").matches ||
            navigator.maxTouchPoints > 0));
}
function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}
function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}
