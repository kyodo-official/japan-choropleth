import type * as L from "leaflet";
import { createChoropleth } from "./core.js";
import type {
  ChoroplethFeature,
  ChoroplethOptions,
  CodeValueRow,
  MunicipalityProperties
} from "./types.js";

const config = {
  dataset: "municipalities",
  objectName: "municipalities",
  nationalPath: "municipalities.topojson",
  prefecturePath: (prefCode: string) =>
    `by-prefecture/${prefCode}/municipalities.topojson`,
  boundaryOverlays: [
    {
      weightMultiplier: 6,
      getBoundaryKey: (properties: MunicipalityProperties) =>
        properties.prefecture
    }
  ],
  getRowKey: (row: CodeValueRow) => row.code,
  getFeatureKey: (feature: ChoroplethFeature<MunicipalityProperties>) =>
    String(feature.id),
  getPopupTitle: (properties: MunicipalityProperties) => properties.displayName
} as const;

/**
 * 市区町村単位のコロプレス地図を作成する
 *
 * @param map Leafletの地図
 * @param rows `{ code, value }` の配列、codeは5桁の市区町村コード
 * @param options 表示設定
 * @returns 追加されたLeaflet GeoJSONレイヤー
 */
export function createMunicipalityChoropleth(
  map: L.Map,
  rows: CodeValueRow[],
  options?: ChoroplethOptions<CodeValueRow, MunicipalityProperties>
): Promise<L.GeoJSON> {
  return createChoropleth(map, rows, config, options);
}

export type {
  ChoroplethOptions,
  CodeValueRow,
  LegendOptions,
  MunicipalityProperties,
  TileLayerOptions
} from "./types.js";
