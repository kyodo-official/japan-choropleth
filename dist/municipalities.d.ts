import type * as L from "leaflet";
import type { ChoroplethOptions, CodeValueRow, MunicipalityProperties } from "./types.js";
/**
 * 市区町村単位のコロプレス地図を作成する
 *
 * @param map Leafletの地図
 * @param rows `{ code, value }` の配列、codeは5桁の市区町村コード
 * @param options 表示設定
 * @returns 追加されたLeaflet GeoJSONレイヤー
 */
export declare function createMunicipalityChoropleth(map: L.Map, rows: CodeValueRow[], options?: ChoroplethOptions<CodeValueRow, MunicipalityProperties>): Promise<L.GeoJSON>;
export type { ChoroplethOptions, CodeValueRow, LegendOptions, MunicipalityProperties, TileLayerOptions } from "./types.js";
