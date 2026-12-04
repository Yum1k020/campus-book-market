# 資料模型與交易

```mermaid
erDiagram
    USERS ||--o{ LISTINGS : sells
    USERS ||--o{ ORDERS : requests
    LISTINGS ||--o{ ORDERS : receives
    USERS {
        bigint user_id PK
        varchar name
        varchar account
        varchar password_hash
        varchar role
        varchar status
        timestamptz created_at
        timestamptz deleted_at
    }
    LISTINGS {
        bigint listing_id PK
        bigint seller_id FK
        varchar name
        varchar author
        integer price
        varchar condition
        varchar status
        timestamptz created_at
    }
    ORDERS {
        bigint order_id PK
        bigint buyer_id FK
        bigint listing_id FK
        varchar contact_email
        varchar status
        timestamptz created_at
        timestamptz activated_at
        timestamptz expires_at
        timestamptz closed_at
    }
```

資料表採 PostgreSQL 未加雙引號識別字（Users / users 等價）。時間為 TIMESTAMPTZ，連線時區 UTC，JSON 回傳 ISO 8601，前端固定 Asia/Taipei。

## 一致性

- `idx_unique_live_account`：帳號轉小寫，只在 deleted_at IS NULL 時唯一；停權名稱仍保留。
- 每商品最多一個 ACTIVE、最多一個 COMPLETED；同買家同商品最多一筆 ACTIVE／QUEUED。
- 延後檢查的 constraint triggers 在 COMMIT 檢查 AVAILABLE／WAITING／SOLD／CANCELLED／REMOVED 與申請狀態一致。
- 所有狀態變更於單一交易完成。先依 user_id 鎖定需要的使用者，再依 listing_id、order_id 升冪鎖定；新增購買前一定鎖商品。
- 寫入請求鎖定目前使用者，再重讀角色與狀態；停權會鎖管理員與目標使用者，順序按 ID 排列。
- 排程不鎖使用者，因此不會反向取得使用者鎖；停權交易取得所有相關商品鎖後，會取消包括剛遞補的申請。
- 取得商品鎖後用 clock_timestamp() 判斷期限。售出需與提供的 order_id 相符，不能用過期申請完成新買家的訂單。
- 排程以 pg_try_advisory_xact_lock(9009) 排除重疊，再以 FOR UPDATE OF l SKIP LOCKED 取得最多 500 個到期商品，交易提交後釋放鎖。每輪 30 秒；若一批已滿，同一輪內繼續開下一個有界批次（上限 20 秒），大量同時到期也能在 60 秒內遞補。失敗整批回滾，下一輪重試。
- 申請時若第一順位已逾期而排程尚未處理，同一交易內先結束逾期單並遞補，再檢查重複申請；任何後續失敗都會整筆回滾。
- 每筆交易排序 `(created_at,order_id)`，遞補不修改建立時間；順位即時計算，不儲存。
- 資料庫拒絕實體 DELETE 與商品／申請終態改寫；管理員不具有代賣家成交的 API。

## REST API

| 方法 | 路徑 | 說明 |
|---|---|---|
| POST | /api/auth/register | name/account/password；建立 USER |
| POST | /api/auth/login | account/password；兩小時 JWT |
| GET | /api/me | 即時身分 |
| GET | /api/listings | q/status/page/per_page；公開販售商品 |
| POST | /api/listings | name/author/price/condition |
| PATCH | /api/listings/:id | 賣家修改 AVAILABLE 商品 |
| POST | /api/listings/:id/cancel | 取消販售與所有有效申請 |
| POST | /api/listings/:id/orders | contact_email；購買／候補 |
| POST | /api/orders/:id/cancel | 取消自己的有效申請 |
| POST | /api/listings/:id/complete | order_id；賣家確認售出 |
| GET | /api/me/orders | 自己的購買申請、順位、期限 |
| GET | /api/me/listings | 自己商品與申請者；授權聯絡信箱 |
| GET | /api/admin/users | user_id/status/page/per_page |
| GET | /api/admin/listings | user_id（賣家）/listing_id/status/page/per_page |
| GET | /api/admin/orders | user_id（買家或該商品賣家）/listing_id/status/page/per_page |
| POST | /api/admin/users/:id/suspend | 停權 USER，同交易移除商品與遞補 |
| POST | /api/admin/listings/:id/remove | 移除販售中商品 |
| GET | /api/health | 資料庫連線健康檢查 |

所有受保護端點需 `Authorization: Bearer <JWT>`。管理查詢的 status 必須是該資源的合法狀態，否則回 400。409 的 error_code 區分 ACCOUNT_TAKEN、DUPLICATE_ORDER、LISTING_FROZEN、TERMINAL_LISTING、TERMINAL_ORDER、STALE_ORDER 等；連線池耗盡回 503 SERVICE_BUSY。錯誤為 `{"error_code":"...","message":"中文訊息"}`；400 輸入不合法、401 未登入／無效／已刪除、403 停權／越權、404 不存在、409 衝突。查詢／更新 200，建立 201。

公開清單先篩選後計數，預設每頁 20、最大 100，以 created_at DESC, listing_id DESC 排序。查無結果 total_pages=0；超過末頁仍回傳空 items 與實際總數。

含身分驗證的回應均 no-store。公開清單、買家申請及管理清單不回傳 contact_email；僅 /api/me/listings 中當前未到期 ACTIVE 申請包含它。密碼雜湊不進入任何 API 回應。
