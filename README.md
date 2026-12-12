# 九巴路線圖生成器 KMB Route Map Generator

非官方工具：輸入九巴路線號碼，自動載入站點並生成 A4 路線圖，可下載 PNG。

**網站：** https://lyhpandaking.github.io/RouteMapGenerator/

## 功能

- 搜尋九巴路線，自動列出去程／回程及特別班次
- 站點資料來自 [data.etabus.gov.hk](https://data.etabus.gov.hk) 開放資料（雙語站名）
- 三種路線模式：單向、雙向（去程＋回程）、循環線（可選循環點）
- 三種樣式：KMB 舊版、KMB 新版、E-Display
- 可編輯收費、目的地（中／英）及站點列表（每行一站，格式：`中文站名 | English`）
- A4 直向預覽（794 × 1123），下載 2 倍解像度 PNG（1588 × 2246）

## 使用方法

1. 輸入路線號碼（例如 `960`），按「搜尋」
2. 選擇去程／回程方向及路線模式
3. 按需要修改收費、目的地及站名，預覽會自動更新
4. 按「Download PNG」下載路線圖

## 技術

純靜態網站（HTML / CSS / JavaScript），以 Canvas 繪製路線圖，
透過 GitHub Pages 部署，毋須後端伺服器。

```
index.html      頁面結構
style.css       樣式
js/api.js       九巴開放資料 API
js/search.js    路線搜尋與方向載入
js/editor.js    站點列表編輯、目的地、循環點
js/layout.js    站點排版計算
js/draw.js      路線圖繪製（三種樣式）
js/download.js  PNG 下載
js/app.js       主程式與事件綁定
```

## 免責聲明

本工具與九巴（KMB）無關，站點資料只供參考，請以九巴官方公布為準。
