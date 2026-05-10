import { createChoropleth } from "./core.js";
const config = {
    dataset: "electoral-districts",
    objectName: "electoralDistricts",
    nationalPath: "electoral-districts.topojson",
    prefecturePath: (prefCode) => `by-prefecture/${prefCode}/electoral-districts.topojson`,
    strokeWeightMultiplier: 4,
    boundaryOverlays: [
        {
            weightMultiplier: 6,
            getBoundaryKey: (properties) => properties.prefectureCode
        }
    ],
    getRowKey: (row) => row.code,
    getFeatureKey: (feature) => String(feature.id),
    getPopupTitle: (properties) => properties.name
};
/**
 * 小選挙区単位のコロプレス地図を作成する
 *
 * @param map Leafletの地図
 * @param rows `{ code, value }` の配列、codeは4桁の小選挙区コード
 * @param options 表示設定
 * @returns 追加されたLeaflet GeoJSONレイヤー
 */
export function createElectoralDistrictChoropleth(map, rows, options) {
    return createChoropleth(map, rows, config, options);
}
