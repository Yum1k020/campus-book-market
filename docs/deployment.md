# 上線部署交接說明（書嶼 Campus Books）

本文件給負責部署的人（或 AI 代理）使用，目標是把整套系統正式上線，滿足《資料庫系統規格書》的部署要求：後端走 HTTPS、PostgreSQL 常駐、每 30 秒的逾期排程持續執行、前端可公開瀏覽。

> 程式功能已完成，33 項自動化驗收測試全數通過。**部署時不要改動業務邏輯、資料庫 schema 或測試**，只做部署設定。

---

已完成部署，實際網址、驗證結果與限制見 [正式部署紀錄](production-status.md)。下列步驟供重建與維護參考。

## 1. 系統組成

| 元件 | 內容 | 部署方式（建議） |
|---|---|---|
| PostgreSQL（本機 16／正式 18） | 資料庫；schema 在 `database/schema.sql` | Railway PostgreSQL 外掛 |
| API | Flask + gunicorn，`Dockerfile` 建置，監聽 `$PORT`，健康檢查 `GET /api/health` | Railway 服務 `api`，設定檔 `railway.toml` |
| Worker | 同一個映像檔，啟動指令 `python worker.py`；每 30 秒處理逾期申請，**必須常駐、只開一個** | Railway 服務 `worker`，設定檔 `railway.worker.toml` |
| 前端 | React 19 + Vite 6 + Tailwind 4 靜態網站（`frontend/`），hash 路由（`#/orders` 等），不需伺服器端路由設定 | GitHub Pages，工作流程 `.github/workflows/pages.yml` 已寫好 |

- GitHub repo：`https://github.com/Yum1k020/campus-book-market`（分支 `main`）
- 前端網址（啟用 Pages 後）：`https://yum1k020.github.io/campus-book-market/`

GitHub Pages 只能服務靜態檔案，不能執行 Flask 或 PostgreSQL；不能用會自動休眠的服務，否則無法保證到期後 60 秒內遞補。需確認平台方案與實際用量，**未經帳戶擁有人同意不啟用付費方案**；最低方案也不代表符合指定 4 vCPU / 8 GB 驗收環境。

替代方案：若不用 Railway，可用任何能跑 Docker、提供 PostgreSQL 與常駐背景程序的平台（Render、Fly.io）。元件與環境變數相同；Render 的 Background Worker 為付費方案。

---

## 2. 部署前必做：把本機最新程式推上 GitHub

2026-12-04 已推送最新版本（`1b9191e`），GitHub Actions 測試及 Pages 發佈均成功。之後修改時，在專案根目錄執行：

```bash
git add -A
git status            # 確認沒有 .local/、.venv/、node_modules/、dist/、.env（已列在 .gitignore）
git commit -m "Finish spec requirements, redesign frontend, add deploy docs"
git push origin main
```

`.local/` 內含本機管理員密碼與 JWT 密鑰，**絕對不可提交**，也不可沿用到正式環境。

---

## 3. 環境變數

API 與 worker 兩個服務都要設定相同的三個變數：

| 變數 | 值 | 說明 |
|---|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}`（Railway 變數參照） | PostgreSQL 連線字串，`postgresql://...` 格式 |
| `JWT_SECRET` | 執行 `python3 -c "import secrets;print(secrets.token_urlsafe(48))"` 產生 | **至少 32 字元**，否則程式拒絕啟動；兩個服務必須相同 |
| `FRONTEND_ORIGINS` | `https://yum1k020.github.io` | CORS 允許來源，只填 origin，不含路徑、結尾不加 `/`；多個以逗號分隔 |

`PORT` 由 Railway 自動提供，不需設定。

前端只需要一個**建置時**變數（GitHub repo 的 Actions variable）：

| 變數 | 值 |
|---|---|
| `VITE_API_URL` | API 的公開網址，例如 `https://campus-book-api-production.up.railway.app`。**不要**加 `/api`，也不要加結尾 `/`（前端會自動接 `/api/...`） |

---

## 4. 部署步驟（Railway + GitHub Pages）

### 4.1 建立 Railway 專案與資料庫
1. 登入 https://railway.com（用 GitHub 帳號），**New Project → Deploy from GitHub repo**，選 `Yum1k020/campus-book-market`。這會建立第一個服務，把它改名為 `api`。
2. 在專案中 **+ New → Database → PostgreSQL**，服務名稱保持 `Postgres`。

### 4.2 設定 `api` 服務

**Platform update, 2026-12-04:** Railway's legacy Config as Code is deprecated and new services cannot opt into `railway.toml`. For new services, configure the equivalent values directly in the Dashboard, or use the new `.railway/railway.ts` Infrastructure as Code. The TOML files below are reference configurations only. Source: https://docs.railway.com/config-as-code

API Dashboard settings: Dockerfile builder; pre-deploy `flask --app app:create_app init-db`; healthcheck `/api/health`, timeout 60 seconds; restart ON_FAILURE, 10 retries. Worker settings: same Dockerfile; start `python worker.py`; no pre-deploy or HTTP healthcheck; restart ON_FAILURE with 10 retries on the trial plan; one replica. Verify the effective settings on the deployment detail page.

1. 新服務直接在 Dashboard 設定（`railway.toml` 僅作參考）：
   - 用 `Dockerfile` 建置
   - 每次部署前執行 `flask --app app:create_app init-db`（建立資料表、約束、觸發器；**可重複執行**，已驗證）
   - 健康檢查 `/api/health`
2. Variables：加入第 3 節的三個變數。
3. Settings → Networking → **Generate Domain**，取得 `https://xxxx.up.railway.app`。這就是 `VITE_API_URL`。
4. 部署完成後確認：`curl https://xxxx.up.railway.app/api/health` 回傳 `{"status":"ok"}`。

### 4.3 建立 `worker` 服務
1. 專案中 **+ New → GitHub Repo**，再次選同一個 repo，服務改名為 `worker`。
2. Settings → Config-as-code 檔案路徑設為 **`railway.worker.toml`**（重要：不要用 `railway.toml`，否則會套用 HTTP 健康檢查而一直失敗）。
3. Variables：與 `api` 相同的三個變數。
4. **不要** Generate Domain；副本數（replicas）維持 **1**。
5. 查看 Logs，應每 30 秒出現一行 `Expired 0 orders`（或處理數量）。

### 4.4 建立管理員帳號
規格不允許從網頁註冊管理員，必須用指令建立。在 `api` 服務開 shell（Railway CLI：`railway ssh --service api`，或網頁的服務 shell 功能）後執行：

```bash
flask --app app:create_app create-admin --account admin --name 管理員
# 依提示輸入密碼，避免密碼出現在命令歷史。
```

密碼交給使用者本人保管，不要寫進 repo。

### 4.5 前端上線（GitHub Pages）
1. GitHub repo → Settings → Pages → Build and deployment → Source 選 **GitHub Actions**。
2. Settings → Secrets and variables → Actions → **Variables** 分頁 → New repository variable：`VITE_API_URL` = 第 4.2 步的 API 網址。
3. Actions → **Publish website** → Run workflow（之後每次 push 到 `main` 會自動重新發布）。
4. 開啟 `https://yum1k020.github.io/campus-book-market/`。

若改用其他網域放前端，記得同步更新 API 的 `FRONTEND_ORIGINS`，並把 workflow 裡的 `VITE_BASE_PATH` 改成對應路徑（根網域用 `/`）。

---

## 5. 上線後驗收清單

逐項確認並記錄結果：

- [ ] `GET https://<api>/api/health` 成功，且網址為 HTTPS
- [ ] 前端開啟正常，瀏覽器主控台無 CORS 錯誤
- [ ] 在網站上註冊新帳號 → 登入 → 上架一本書
- [ ] 用第二個帳號申請購買，成為第一順位；第三個帳號申請成為候補
- [ ] 賣家在「我的書架」看得到第一順位的聯絡信箱，候補者的看不到
- [ ] 賣家確認售出後，候補申請自動取消、商品顯示已售出
- [ ] 管理員登入，「管理中心」可查詢、停權、移除商品
- [ ] `worker` Logs 每 30 秒一行，持續運作且只有一個副本
- [ ] 逾期遞補實測（選做，需 24 小時）：讓第一順位不處理，24 小時後 60 秒內自動遞補給下一位

### 效能壓測注意
`backend/benchmark.py` 會**直接寫入大量假資料**（10,000 商品、50,000 申請），只能對**另一套測試用資料庫與 API**執行，**不可對正式資料庫執行**。在規格指定的 4 vCPU / 8 GB 測試環境中：

```bash
TEST_DATABASE_URL=<測試資料庫> JWT_SECRET=<該測試 API 的密鑰> \
python backend/benchmark.py --url https://<測試 API> --seconds 300 --output docs/benchmark-result.json
```

合格標準：查詢 p95 < 1 秒、HTTP 5xx < 1%。

---

## 6. 不要做的事

- 不要修改 `backend/app.py` 業務邏輯、`database/schema.sql`、`backend/tests/`，它們已通過全部驗收測試。
- 不要把 `worker` 開成多個副本或併入 API 程序（程式有 advisory lock 保護，但規格要求獨立常駐程序）。
- 不要提交 `.local/`、`.env`、任何密碼或 `JWT_SECRET`。
- 不要對正式資料庫執行 `benchmark.py` 或 `preview_seed.py`（後者會建立示範帳號與書籍）。
- 正式資料無法實體刪除（觸發器保護歷史紀錄），測試資料請用另一個資料庫。

---

## 7. 常見問題

| 症狀 | 原因與處理 |
|---|---|
| API 啟動即失敗：`DATABASE_URL and a JWT_SECRET of at least 32 characters are required` | 環境變數沒設或 `JWT_SECRET` 太短 |
| 前端顯示「服務尚未連線」或「暫時無法連線到伺服器」 | `VITE_API_URL` 未設定或錯誤（改完要重跑 Pages workflow），或 API 沒啟動 |
| 瀏覽器主控台出現 CORS 錯誤 | `FRONTEND_ORIGINS` 與前端 origin 不完全相同（大小寫、`https`、多了路徑或 `/`） |
| worker 一直重啟、顯示健康檢查失敗 | `worker` 服務誤用了 `railway.toml`，改成 `railway.worker.toml` |
| 登入後一直被登出 | `api` 與 `worker` 以外又有其他 API 實例使用不同 `JWT_SECRET`；所有 API 實例密鑰須一致 |
| 前端頁面空白 | 檢查 `VITE_BASE_PATH` 與實際路徑是否相符（GitHub Pages 專案頁為 `/campus-book-market/`） |

---

## 8. 營運注意事項

- 服務重啟後資料保留；啟動時可重跑 schema，但不可在正式環境執行 tests、benchmark 或 preview_seed。
- 定期備份 PostgreSQL；限制資料庫公開連線與權限，應用程式不應以公開可用的超級使用者憑證運作。
- 監控到期 ACTIVE 的最老逾期秒數、排程錯誤、HTTP 5xx、查詢 p95。測試環境時鐘透過修改測試訂單啟用時間，不提供公開改時鐘端點。
- 若大量商品同時逾期超過每批 500，或鎖定超過 30 秒，需按實測調整批量／容量以達到 60 秒 SLA；不能僅憑排程間隔宣稱達標。
- 正式環境須補跑指定硬體壓測、完整瀏覽器版本矩陣與五位首次使用者測試，詳見 acceptance.md。
