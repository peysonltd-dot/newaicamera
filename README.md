# PEYSON Laser Live Print

現場雷雕用的前後台系統，支援手寫簽名、打字、活動字體、取件流水號與飛鵝 Wi-Fi 出票機。

## 網頁

- 前台：`/`
- 後台：`/admin`
- 健康檢查：`/health`

## 名牌雷雕

全新資料目錄以名牌流程啟動。後台「場次設定 → 操作流程」可切回一般手寫／打字，會保留各流程字體勾選狀態與訂單。既有資料目錄或舊備份維持原流程與字體庫；不會在重啟時自動補回已刪除的字體。上傳名牌字體時選擇適用語言；批次匯入腳本只用於一般場次。

選擇語言後，名牌前台在字體選項內即時預覽姓名，未輸入時顯示範例。微軟正黑體若無法在裝置上載入，僅前台以裝置黑體預覽，製作端仍指定微軟正黑體。預覽在裝置內完成，送單以姓名、字體和語言為準。後台可複製姓名或下載透明 PNG，後者依訂單的輸出尺寸在製作電腦產生。微軟正黑體需已安裝於該電腦。請用取消勾選保留歷史訂單輸出所需的字體，不要刪除。其他流程仍儲存原始 PNG。

隨峰體 v0.102（cjkFonts）、Aguafina Script（前台依活動文案顯示 Aquafina Script）、Alegreya 字型與授權在 `public/plate-fonts/`。訂單驗證用的 `plate-glyphs.json` 依子目錄名稱索引，內容為各檔 Unicode cmap 的字元集合；替換字檔時同步更新。

## 第一版功能

### 前台
- 手寫簽名與簡單圖案
- Apple Pencil、一般觸控筆、手指、滑鼠
- Pointer Events 與合併事件取樣
- 輕度二次曲線平滑
- 三種筆畫粗細
- 復原、重做、清除
- 打字、字數限制與活動字體選擇
- 自動置中、依雷雕範圍縮放
- 高解析透明 PNG
- 手寫內容同步輸出 SVG
- 送出後三位數取號
- 依場次設定自動出票

### 後台
- 密碼登入
- 每 3 秒更新製作佇列
- 等待、製作中、完成、取消狀態
- PNG／SVG 下載，檔名直接使用取件號碼
- 補印票券
- 活動名稱、輸入模式、字數、輸出尺寸、雷雕比例設定
- 上傳 TTF、OTF、WOFF、WOFF2 活動字體
- 所有字體均可勾選「前台使用」，取消勾選只隱藏，不刪除字型檔或舊訂單。
- 新上傳字體預設僅保留於後台；上傳時可勾選啟用，也可日後在字體庫開啟。
- 字體啟用狀態隨活動資料保存，重啟、重製活動及備份還原均沿用；不再強制補回內建字體。
- 可用 `scripts/import-font-pack.js` 匯入使用者提供的字體包，先備份、上傳成功後才切換前台字體；舊字體保留於後台。字體檔不需加入程式碼或設為內建。
- 流水號重設
- 出票機狀態檢查

## 環境變數

```env
ADMIN_PASSWORD=請設定後台密碼
DATA_DIR=/var/data
FEIE_API_URL=https://api.jp.feieyun.com/Api/Open/
FEIE_USER=飛鵝開放平台USER
FEIE_UKEY=飛鵝開放平台UKEY
FEIE_SN=出票機SN
```

USER、UKEY、SN 只能設定在 Render 環境變數，不可放進前端或提交到 GitHub。

## Render 部署

1. 從此 repository 建立新的 Web Service。
2. Branch 選擇 `laser-liveprint-v1`。
3. Build Command：`npm install`
4. Start Command：`npm start`
5. 設定上述環境變數。
6. 正式活動需掛載 Persistent Disk，Mount Path 設為 `/var/data`，並將 `DATA_DIR` 設為 `/var/data`。

沒有 Persistent Disk 時，Render 重啟或重新部署可能清除流水號、訂單與上傳字體，不可直接用於正式活動。

## 本機測試

```bash
npm install
cp .env.example .env
npm start
```

開啟 `http://localhost:10000`，後台為 `http://localhost:10000/admin`。

## 匯入活動字體包

先部署支援「前台使用」勾選框的版本。字體包的 `manifest.json` 包含 `fonts` 陣列，每款指定 `name`、相對路徑 `file`、`mime` 及檔案 `sha256`。透過環境變數傳入 `ADMIN_PASSWORD`，不把密碼寫進指令或提交至 GitHub。

```bash
# 預覽匯入，不修改系統
node scripts/import-font-pack.js https://YOUR-SERVICE.onrender.com /path/to/manifest.json /private/backup-directory
# 先備份，再啟用包內字體、停用其餘字體
node scripts/import-font-pack.js https://YOUR-SERVICE.onrender.com /path/to/manifest.json /private/backup-directory --apply
```

重複匯入同一檔案不新增重複字體。此操作不重啟服務，也不更新訂單、流水號或其他場次設定；產生的完整備份應保存在私人位置，不提交至程式碼庫。

## 飛鵝出票

使用 `Open_printMsg`，SHA1 簽章為 `USER + UKEY + UNIX timestamp`。客人送出成功後系統先建立取件號，再非同步送出票指令；即使出票暫時失敗，後台仍保留工作並可按「補印票券」重試。
