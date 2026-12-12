# 九巴舊版路線圖生成器 KMB Old-Style Route Map Generator

非官方工具：融合九巴開放數據（data.etabus.gov.hk）與 OpenStreetMap，
復刻舊款九巴車廂路線圖，輸出尺寸與官方舊圖相同（**954 × 1320**），
另可生成 A4 PDF 直接列印。

**網站：** https://lyhpandaking.github.io/RouteMapGenerator/

## 功能

- **搜尋路線**：輸入路線號碼，自動載入去程／回程班次與雙語站點，
  自動判斷雙向／單向／循環線佈局（循環線為雙線＋底部連接，循環點可改選）。
- **復刻佈局**：左邊雙線路線圖（右線去程啡紅向下、左線回程橄欖綠向上、
  黃點車站、紅字街道、分段底色），右邊歡迎牌、路線號碼牌
  （過海隧道線紅底、西隧 9 字頭綠底、其餘黑底，可手動覆寫）、
  時間表、收費表、生效日期紅條、乘客熱線。
- **文字佈局編輯**：每行一項 `中文 | English`；
  `@`街道、`^`隧道、`#`高速公路、`&`轉車站、`+`醫院、`=`港鐵站、
  `---`收費分段界線。時間表與收費表同樣以文字格式編輯。
- **OSM 街道**：按站與站之間實際行車路徑（OpenStreetMap／OSRM）
  自動加入途經街道，之後可自行增刪修訂。
- **下載**：PNG（954×1320，與官方舊圖同尺寸）；A4 PDF（滿版闊度置中）。
- **多路線資料庫**：GitHub Pages 不能儲存資料，資料庫以 JSON 檔案形式
  export／import——一個檔案可存多條路線，可傳給任何人在本頁 import
  讀取生成；之後再新增路線再 export，會累積到同一個檔案。
  資料庫同時會存在瀏覽器 localStorage，重新整理不會遺失。

## 檔案結構

- `index.html` / `style.css` — 介面
- `js/api.js` — 九巴開放數據 API
- `js/model.js` — 數據模型與文字格式互轉
- `js/draw.js` — 舊版路線圖繪製（954×1320）
- `js/osm.js` — OpenStreetMap 途經街道
- `js/database.js` — 多路線資料庫 export／import
- `js/download.js` — PNG／A4 PDF 下載
- `js/app.js` — 主程式

## 聲明

非官方工具，與九巴（KMB）無關。站點資料來自 data.etabus.gov.hk 開放資料，
街道資料來自 OpenStreetMap 貢獻者，只供參考，請以官方公布為準。
