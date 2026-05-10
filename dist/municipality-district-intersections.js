import { createChoropleth } from "./core.js";
const config = {
    dataset: "municipality-district-intersections",
    objectName: "municipalityDistrictIntersections",
    nationalPath: "municipality-district-intersections.topojson",
    prefecturePath: (prefCode) => `by-prefecture/${prefCode}/municipality-district-intersections.topojson`,
    boundaryOverlays: [
        {
            weightMultiplier: 4,
            getGroupKey: (properties) => properties.municipalityCode,
            getBoundaryKey: (properties) => properties.districtCode
        },
        {
            weightMultiplier: 6,
            getBoundaryKey: (properties) => properties.districtPrefectureCode
        }
    ],
    getRowKey: (row) => row.code,
    getFeatureKey: (feature) => String(feature.id),
    getPopupTitle: (properties) => `${properties.municipalityName}(${properties.districtName})`
};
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
export function createMunicipalityDistrictChoropleth(map, rows, options) {
    return createChoropleth(map, rows, config, options);
}
