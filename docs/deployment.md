# GitHub Pages + Railway

GitHub Pages 只能服務靜態檔案，不能執行 Flask 或 PostgreSQL。前端由 GitHub Actions 發佈，後端、資料庫及排程需常駐執行環境。不能用會自動休眠的服務保證到期後 60 秒內遞補。

## Railway

1. 在 Railway 建立專案，加入 PostgreSQL，確認使用持久化磁碟與備份。
2. 從 `Yum1k020/campus-book-market` 的 `main` 建立 API 服務，根目錄使用專案根；會讀取 Dockerfile / railway.toml。
3. 設定 `DATABASE_URL`（引用 PostgreSQL 服務）、至少 32 字元隨機 `JWT_SECRET`、`FRONTEND_ORIGINS=https://yum1k020.github.io`。秘密只放平台環境變數，不寫入 Git。
4. API 的 pre-deploy command 執行 `flask --app app:create_app init-db`。產生 HTTPS 網域，確認 `/api/health` 回傳 ok。
5. 用相同原始碼建立另一個 worker 服務，設定相同 DATABASE_URL / JWT_SECRET，啟動命令改為 `python worker.py`。**清除 HTTP healthcheckPath 及 pre-deploy command**（worker 無 HTTP 監聽、資料表由 API 遷移）。worker 不需要公開網域。
6. API 與 worker 都關閉休眠；確認 worker 日誌持續每 30 秒處理，並設監控與重啟。
7. 使用平台 shell 執行 `flask --app app:create_app create-admin`，互動輸入管理員名稱、帳號與密碼。請勿把正式密碼貼進 GitHub、README 或聊天。

需確認平台方案與實際用量；最低方案不代表符合指定 4 vCPU / 8 GB 驗收環境。未經帳戶擁有人同意不啟用付費方案。

## GitHub Pages

1. Repository → Settings → Pages → Source 選 GitHub Actions。
2. Settings → Secrets and variables → Actions → Variables：新增 `VITE_API_URL` 為 API HTTPS 根網址（不含 `/api`）。這是公開前端設定，不能放秘密。
3. 執行 `Publish website` 工作流程，成功後前端位於 `https://yum1k020.github.io/campus-book-market/`。
4. 變更 API 網址後重新執行 workflow，因 Vite 在建置時嵌入網址。
5. 確認 Pages HTTPS 與 API HTTPS，使用正式網站註冊、上架、購買、取消與遞補。

## 營運驗證

- 服務重啟後資料保留；啟動時可重跑 schema，但不可在正式環境執行 tests、benchmark 或 preview_seed。
- 定期備份 PostgreSQL；限制資料庫公開連線與權限，應用程式不應以公開可用的超級使用者憑證運作。
- 監控到期 ACTIVE 的最老逾期秒數、排程錯誤、HTTP 5xx、查詢 p95。測試環境時鐘透過修改測試訂單啟用時間，不提供公開改時鐘端點。
- 若大量商品同時逾期超過每批 500，或鎖定超過 30 秒，需按實測調整批量／容量以達到 60 秒 SLA；不能僅憑排程間隔宣稱達標。
- 正式環境須補跑指定硬體壓測、完整瀏覽器版本矩陣與五位首次使用者測試，詳見 acceptance.md。
