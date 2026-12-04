# 正式部署紀錄

- 網站：https://yum1k020.github.io/campus-book-market/
- API：https://api-production-59b2d2aa.up.railway.app
- GitHub：https://github.com/Yum1k020/campus-book-market
- Railway：https://railway.com/project/c0403389-fef8-44ce-9866-53507832406f
- 部署使用 main 的業務程式（360fea1），由 Railway CLI 上傳；前端由 GitHub Actions 發布。

## 實際服務

PostgreSQL 18 使用持久 volume，API 使用 Dockerfile、初始化資料庫指令及 /api/health 健康檢查。
Worker 啟動 python worker.py，每 30 秒執行，一個副本，關閉自動休眠。
API 與 worker 目前採 ON_FAILURE、最多 10 次重啟；持續失敗需人工處理。
JWT 密鑰獨立產生，worker 參照 API 密鑰；資料庫僅私網連線。
正式管理員資料僅存本機 .local/production-admin.json（權限 0600），未提交 GitHub。
驗證使用的暫時 SSH 金鑰已撤銷。

## 已驗證

- 三個 Railway 服務成功執行，API HTTPS 健康檢查通過。
- GitHub Pages 發布成功，公開 JavaScript 包含正式 API 網址。
- 跨來源 CORS 請求及瀏覽器預檢允許 GitHub Pages origin。
- 真實 API 註冊、登入、刊登、第一順位與候補、取消及遞補、確認成交通過。
- 僅賣家可見當前第一順位信箱，候補信箱不回傳，回應 no-store。
- 透過私有資料庫連線將驗證訂單設為逾期，未呼叫申請端點；獨立 worker 在 9 秒內將它改為 EXPIRED。
- 管理員停權成功，原 JWT 隨即遭拒。
- 驗證用商品 1、2 已結案，三個驗證帳號已停權，公開書單無測試商品；保留歷史資料。
- 先前 33 項自動化測試及前端 build 通過。

## 維護與限制

Railway 帳戶目前為 30 天或 US$5 額度試用（以帳戶顯示的剩餘額度為準），未購買付費方案；試用終止會影響服務，需在帳戶內安排續用。
試用資源上限不是規格指定的 4 vCPU / 8 GB，因此不能將本次部署宣稱為指定硬體效能驗收通過。
完整瀏覽器版本矩陣與五位首次使用者易用性驗收尚未完成。

GitHub Pages 隨 main 推送重新發布。Railway 本次使用 CLI 部署；不要假設 GitHub push 已更新後端。
更新後端時，從乾淨的專案根目錄執行 railway up --service api --detach，待健康後再執行 railway up --service worker --detach，並確認兩者狀態及排程日誌。
舊 railway.toml / railway.worker.toml 是參考值；新服務實際設定由 Railway Dashboard/API 管理，避免依賴即將停止支援的舊設定格式。
