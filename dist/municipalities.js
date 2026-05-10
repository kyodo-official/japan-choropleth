import { createChoropleth } from "./core.js";
const config = {
    dataset: "municipalities",
    objectName: "municipalities",
    nationalPath: "municipalities.topojson",
    prefecturePath: (prefCode) => `by-prefecture/${prefCode}/municipalities.topojson`,
    boundaryOverlays: [
        {
            weightMultiplier: 6,
            getBoundaryKey: (properties) => properties.prefecture
        }
    ],
    getRowKey: (row) => row.code,
    getFeatureKey: (feature) => String(feature.id),
    getPopupTitle: (properties) => properties.displayName
};
/**
 * 市区町村単位のコロプレス地図を作成する
 *
 * @param map Leafletの地図
 * @param rows `{ code, value }` の配列、codeは5桁の市区町村コード
 * @param options 表示設定
 * @returns 追加されたLeaflet GeoJSONレイヤー
 */
export function createMunicipalityChoropleth(map, rows, options) {
    return createChoropleth(map, rows, config, options);
}
