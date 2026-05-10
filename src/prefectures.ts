import type * as L from "leaflet";
import { createChoropleth } from "./core.js";
import type {
  ChoroplethFeature,
  ChoroplethOptions,
  CodeValueRow,
  PrefectureProperties
} from "./types.js";

const config = {
  dataset: "prefectures",
  objectName: "prefectures",
  nationalPath: "prefectures.topojson",
  strokeWeightMultiplier: 6,
  getRowKey: (row: CodeValueRow) => row.code,
  getFeatureKey: (feature: ChoroplethFeature<PrefectureProperties>) =>
    String(feature.id),
  getPopupTitle: (properties: PrefectureProperties) => properties.name
} as const;

/**
 * 都道府県単位のコロプレス地図を作成する
 *
 * @param map Leafletの地図
 * @param rows `{ code, value }` の配列、codeは2桁の都道府県コード
 * @param options 表示設定
 * @returns 追加されたLeaflet GeoJSONレイヤー
 */
export function createPrefectureChoropleth(
  map: L.Map,
  rows: CodeValueRow[],
  options?: ChoroplethOptions<CodeValueRow, PrefectureProperties>
): Promise<L.GeoJSON> {
  return createChoropleth(map, rows, config, options);
}

export type {
  ChoroplethOptions,
  CodeValueRow,
  LegendOptions,
  PrefectureProperties,
  TileLayerOptions
} from "./types.js";
