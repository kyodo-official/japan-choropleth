import type * as L from "leaflet";
import type { ChoroplethOptions, CodeValueRow, ElectoralDistrictProperties } from "./types.js";
/**
 * 小選挙区単位のコロプレス地図を作成する
 *
 * @param map Leafletの地図
 * @param rows `{ code, value }` の配列、codeは4桁の小選挙区コード
 * @param options 表示設定
 * @returns 追加されたLeaflet GeoJSONレイヤー
 */
export declare function createElectoralDistrictChoropleth(map: L.Map, rows: CodeValueRow[], options?: ChoroplethOptions<CodeValueRow, ElectoralDistrictProperties>): Promise<L.GeoJSON>;
export type { ChoroplethOptions, ElectoralDistrictProperties, CodeValueRow, LegendOptions, TileLayerOptions } from "./types.js";
