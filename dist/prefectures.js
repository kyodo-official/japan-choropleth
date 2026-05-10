import { createChoropleth } from "./core.js";
const config = {
    dataset: "prefectures",
    objectName: "prefectures",
    nationalPath: "prefectures.topojson",
    strokeWeightMultiplier: 6,
    getRowKey: (row) => row.code,
    getFeatureKey: (feature) => String(feature.id),
    getPopupTitle: (properties) => properties.name
};
/**
 * 都道府県単位のコロプレス地図を作成する
 *
 * @param map Leafletの地図
 * @param rows `{ code, value }` の配列、codeは2桁の都道府県コード
 * @param options 表示設定
 * @returns 追加されたLeaflet GeoJSONレイヤー
 */
export function createPrefectureChoropleth(map, rows, options) {
    return createChoropleth(map, rows, config, options);
}
