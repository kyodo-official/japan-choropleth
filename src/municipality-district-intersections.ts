import type * as L from "leaflet";
import { createChoropleth } from "./core.js";
import type {
  ChoroplethFeature,
  ChoroplethOptions,
  CodeValueRow,
  MunicipalityDistrictProperties,
} from "./types.js";

const config = {
  dataset: "municipality-district-intersections",
  objectName: "municipalityDistrictIntersections",
  nationalPath: "municipality-district-intersections.topojson",
  prefecturePath: (prefCode: string) =>
    `by-prefecture/${prefCode}/municipality-district-intersections.topojson`,
  boundaryOverlays: [
    {
      weightMultiplier: 4,
      getGroupKey: (properties: MunicipalityDistrictProperties) =>
        properties.municipalityCode,
      getBoundaryKey: (properties: MunicipalityDistrictProperties) =>
        properties.districtCode
    },
    {
      weightMultiplier: 6,
      getBoundaryKey: (properties: MunicipalityDistrictProperties) =>
        properties.districtPrefectureCode
    }
  ],
  getRowKey: (row: CodeValueRow) => row.code,
  getFeatureKey: (
    feature: ChoroplethFeature<MunicipalityDistrictProperties>
  ) => String(feature.id),
  getPopupTitle: (properties: MunicipalityDistrictProperties) =>
    `${properties.municipalityName}(${properties.districtName})`
} as const;

/**
 * 市区町村と小選挙区の重なり単位のコロプレス地図を作成する
 *
 * @param map Leafletの地図
 * @param rows `{ code, value }` の配列、codeは市区町村コードと小選挙区コードをつなげたID
 * @param options 表示設定
 * @returns 追加されたLeaflet GeoJSONレイヤー
 *
 * @example
 * ```ts
 * await createMunicipalityDistrictChoropleth(map, [{ code: "011010101", value: 56.8 }])
 * ```
 */
export function createMunicipalityDistrictChoropleth(
  map: L.Map,
  rows: CodeValueRow[],
  options?: ChoroplethOptions<CodeValueRow, MunicipalityDistrictProperties>
): Promise<L.GeoJSON> {
  return createChoropleth(map, rows, config, options);
}

export type {
  ChoroplethOptions,
  CodeValueRow,
  LegendOptions,
  MunicipalityDistrictProperties,
  TileLayerOptions
} from "./types.js";
