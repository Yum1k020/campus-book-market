# 驗收紀錄

驗證日期：2026-12-04（Asia/Taipei）。基準：《資料庫系統規格書》10 頁，FR-01～FR-15、TC-01～TC-21。

## 已完成

本機 PostgreSQL 16、Flask API：`pytest backend/tests -q` 共 33 項通過。測試隔離資料，使用真正 PostgreSQL、資料庫鎖與交易，未用 SQLite 或記憶體資料替代。

| 規格案例 | 自動化驗證 |
|---|---|
| TC-01 | 不分大小寫重複註冊 409；注入 ADMIN 不生效 |
| TC-02 | 錯誤密碼 401，正確 JWT 有效期 7200 秒 |
| TC-03 | 成功上架 201，seller_id 取登入者 |
| TC-04 | 無 JWT 取得個人紀錄回 401 |
| TC-05 | 第一位 ACTIVE，後續 QUEUED，順位及 24 小時期限 |
| TC-06 | 第一位取消遞補；候補取消不改當前期限 |
| TC-07 | 到期 EXPIRED、遞補、重跑不重設期限 |
| TC-08 | 售出 COMPLETED／SOLD、其他候補取消、終態不可重開 |
| TC-09 | 無候補取消及逾期都恢復 AVAILABLE |
| TC-10 | 自購 403、重複有效申請 409 |
| TC-11 | 自己修改成功、他人 403、WAITING 凍結 409 |
| TC-12 | 賣家取消與管理移除原子取消申請 |
| TC-13 | 停權後舊 JWT 403、商品移除、申請遞補、歷史完成保留 |
| TC-14 | 公開狀態篩選、大小寫搜尋、個人隔離與管理權限 |
| TC-15 | 200 個執行緒同時送出 API 申請，全數 201；1 ACTIVE、199 QUEUED |
| TC-16 | 到期排程與售出並行；舊 order_id 409、新買家只遞補一次 |
| TC-17 | 已刪除名稱可重用，新 user_id；舊 JWT 401；停權名稱 409 |
| TC-18 | created_at 相同時，order_id 較小者優先 |
| TC-19 | advisory lock 排除重疊；SKIP LOCKED 略過、下輪只遞補一次 |
| TC-20 | 僅賣家可見未到期 ACTIVE 信箱；遞補後更換、到期隱藏；no-store |
| TC-21 | 21 筆的第 2／3 頁、上限 100、錯誤分頁參數、無結果 |

另驗證：衝突錯誤碼區分帳號重複（ACCOUNT_TAKEN）與重複申請（DUPLICATE_ORDER）；管理查詢狀態值不合法回 400、申請依使用者查詢同時涵蓋買家與賣家；第一順位已逾期但排程尚未執行時，申請會在同一交易先結束逾期單，不會阻擋新申請；申請失敗時連同已執行的逾期處理整筆回滾。以及非法價格（0、小數、boolean）、空白名稱／作者、非法書況／信箱及資料庫跨表不一致與實體刪除的阻擋。

前端 `npm run build` 成功。以 headless Brave 開啟正式建置與開發版本，連線真實 API 與 PostgreSQL，於 375px 與 1280px 截圖檢查探索、購買紀錄、我的書架、管理中心、註冊（中文欄位提示）與申請視窗，無主控台錯誤；並實際透過畫面送出購買申請，資料庫確認新申請為 ACTIVE、商品轉 WAITING。

## 效能測試

`backend/benchmark.py`：10,000 商品、50,000 申請、200 HTTP 用戶各自維持一條連線、持續 300 秒；90% 查詢、10% 申請＋取消寫入。結果（`benchmark-result.json`）：

| 指標 | 結果 | 規格 |
|---|---|---|
| 請求數 | 316,559 | — |
| 伺服器 HTTP 5xx | 0（0%） | < 1% |
| 查詢 p95 | 9.97 ms | < 1 秒 |
| 寫入 p95 | 16.01 ms | — |

舊版壓測曾顯示 21% 的「5xx」：原因是用戶端每個請求都開新 TCP 連線，約每秒 1,000 次時耗盡 macOS 暫用連接埠（`EADDRNOTAVAIL`），被當成 599 計入 5xx，並非伺服器錯誤。新版改用持續連線，並把用戶端連線錯誤（transport_errors）與伺服器 5xx 分開回報。這是本機量測，不是指定 4 vCPU / 8 GB 環境認證。

## 發佈進度

2026-12-04：提交 `1b9191e` 已推送 GitHub，Verify specification 與 Publish website 兩個工作流程成功；公開 HTTPS 前端 `https://yum1k020.github.io/campus-book-market/` 已回應成功。後端服務仍待 Railway 帳號授權與部署，尚不能使用完整交易功能。

## 尚未驗證，不能宣稱完全驗收

- 正式 HTTPS 後端、PostgreSQL 與每 30 秒背景程序尚須部署；GitHub Pages 前端上線不等於完整系統上線。
- 在指定 4 vCPU / 8 GB 的部署環境重新壓測，確認查詢 p95 < 1 秒及 5 分鐘 200 使用者 HTTP 5xx < 1%。
- 持續背景排程的真實時間驗證：到期後 60 秒內完成，包括大量同時到期與鎖定延遲。自動化測試驗證交易與競爭邏輯，不代替正式服務可用性測試。
- 至少五位首次使用者，四位在登入且資料備妥後三分鐘內上架。不能由單一自動操作代替真人測試。
- Chrome、Safari、Edge 各最新兩個主要版本，以及 375px 手機與 1024px 桌機完整操作矩陣。已做響應式實作，尚未跑完整版本矩陣。

## 需求追蹤

| 需求 | 實作 |
|---|---|
| FR-01、02 | app.py 的 register / login / auth；前端登入註冊視窗 |
| FR-03～05 | create_listing / edit_listing / cancel_listing；我的書架 |
| FR-06～10 | apply / cancel_order / expire_batch / complete；購買與交易紀錄 |
| FR-11～13 | suspend / remove / admin_query；管理中心（使用者、商品、申請分頁與篩選） |
| FR-14 | browse + pagination；公開搜尋與頁碼 |
| FR-15 | my_orders / my_listings；即時計算順位、條件信箱欄位 |
| 資料模型與部分索引 | database/schema.sql；migrate_live_account.sql |
| HTTPS 與背景程序 | GitHub Pages workflow、Dockerfile、worker.py、部署文件；待正式環境驗證 |
