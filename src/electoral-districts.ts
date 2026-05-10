import type * as L from "leaflet";
import { createChoropleth } from "./core.js";
import type {
  ChoroplethFeature,
  ChoroplethOptions,
  CodeValueRow,
  ElectoralDistrictProperties
} from "./types.js";

const config = {
  dataset: "electoral-districts",
  objectName: "electoralDistricts",
  nationalPath: "electoral-districts.topojson",
  prefecturePath: (prefCode: string) =>
    `by-prefecture/${prefCode}/electoral-districts.topojson`,
  strokeWeightMultiplier: 4,
  boundaryOverlays: [
    {
      weightMultiplier: 6,
      getBoundaryKey: (properties: ElectoralDistrictProperties) =>
        properties.prefectureCode
    }
  ],
  getRowKey: (row: CodeValueRow) => row.code,
  getFeatureKey: (feature: ChoroplethFeature<ElectoralDistrictProperties>) =>
    String(feature.id),
  getPopupTitle: (properties: ElectoralDistrictProperties) => properties.name
} as const;

/**
 * 小選挙区単位のコロプレス地図を作成する
 *
 * @param map Leafletの地図
 * @param rows `{ code, value }` の配列、codeは4桁の小選挙区コード
 * @param options 表示設定
 * @returns 追加されたLeaflet GeoJSONレイヤー
 */
export function createElectoralDistrictChoropleth(
  map: L.Map,
  rows: CodeValueRow[],
  options?: ChoroplethOptions<CodeValueRow, ElectoralDistrictProperties>
): Promise<L.GeoJSON> {
  return createChoropleth(map, rows, config, options);
}

export type {
  ChoroplethOptions,
  ElectoralDistrictProperties,
  CodeValueRow,
  LegendOptions,
  TileLayerOptions
} from "./types.js";
