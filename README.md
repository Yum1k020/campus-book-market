# 書嶼 · 校園二手書交易

依《資料庫系統規格書》實作的 React / Tailwind CSS、Flask REST API、PostgreSQL 系統。

- 前端：React 19 + Tailwind CSS 4 現代化介面。探索（搜尋、狀態篩選、分頁）、購買紀錄（順位與 24 小時倒數）、我的書架（申請者順位、聯絡信箱、確認售出）、管理中心；手機底部導覽、欄位即時中文提示、臺北時間。
  - 原始碼：`frontend/src/` — `App.jsx`（路由 `#/`、`#/orders`、`#/shelf`、`#/admin` 與操作）、`pages.jsx`、`dialogs.jsx`、`ui.jsx`（元件）、`lib.js`（API、格式、驗證）。
- 後端：兩小時 JWT、bcrypt、即時角色／停權驗證、參數化 SQL。
- 資料庫：三個實體、外鍵 RESTRICT、部分唯一索引、CHECK、延後檢查的跨表一致性約束。
- 排隊：商品與申請列鎖定；第一順位取消即原子遞補；每 30 秒處理到期。
- 隱私：僅賣家個人紀錄可取得當前未到期第一順位的聯絡信箱；回應 no-store。

## 部署狀態

前端已接上 Railway Flask API、PostgreSQL 與獨立常駐 worker，可註冊、上架及交易。正式 API：https://api-production-59b2d2aa.up.railway.app/api/health

已通過線上交易與排程驗證；Railway 使用試用額度，並非永久免費。指定硬體壓測、完整瀏覽器矩陣與五位真人易用性驗收仍待完成，詳見 [部署紀錄](docs/production-status.md)。

公開原始碼：https://github.com/Yum1k020/campus-book-market

前端已發佈網址：https://yum1k020.github.io/campus-book-market/

## 本機啟動

需 Python 3.9+（部署使用 3.12）、Node.js 22、PostgreSQL 16。或者用 Docker Compose 啟動後端。

```sh
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
cp .env.example .env
# 設定 DATABASE_URL 與至少 32 字元的隨機 JWT_SECRET，將環境變數提供給程序。
cd backend
../.venv/bin/flask --app app:create_app init-db
../.venv/bin/flask --app app:create_app create-admin
../.venv/bin/gunicorn 'app:create_app()' --bind 127.0.0.1:5001 --workers 2 --threads 16
```

另開終端執行排程與前端：

```sh
cd backend
../.venv/bin/python worker.py
```

```sh
cd frontend
npm ci
npm run dev
```

`.env` 不會由 Flask／Gunicorn 自動讀取；請由 shell、容器或平台注入變數。Vite 開發伺服器將 `/api` 代理至 `127.0.0.1:5001`；API 在其他埠時以 `API_PROXY=http://127.0.0.1:8000 npm run dev` 指定。

Docker 方式：在 `.env` 設定 `POSTGRES_PASSWORD`（建議純十六進位，避免 URL 特殊字元）及 `JWT_SECRET`，執行 `docker compose up --build -d`；API 於 `127.0.0.1:8000`，前端以 `API_PROXY=http://127.0.0.1:8000 npm run dev` 啟動。管理員以 `docker compose exec api flask --app app:create_app create-admin` 建立。無內建管理員密碼，公開註冊永遠只能建立 USER。

## 測試

```sh
# 僅允許使用名稱以 _test 結尾的獨立資料庫，測試會清空其中三張資料表。
TEST_DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/campus_book_test .venv/bin/pytest backend/tests -q
cd frontend
npm ci
npm run build
```

`backend/benchmark.py` 提供 10,000 商品／50,000 申請／200 HTTP 用戶／5 分鐘測試（含 10% 寫入）。**會重建指定測試資料**。本機結果：0 筆伺服器 5xx、查詢 p95 9.97 ms；詳見 [驗收紀錄](docs/acceptance.md)。

## 文件

- [資料模型、交易與 API](docs/architecture.md)
- [GitHub Pages + Railway 部署](docs/deployment.md)
- [需求與驗收狀態](docs/acceptance.md)
- [建表 SQL](database/schema.sql)
- [既有帳號唯一性遷移](database/migrate_live_account.sql)

不包含金流、物流、推播、圖片儲存、退貨、售出重開、自行註銷或帳號復權。
