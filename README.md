# FVTT Actor Discord Bot

一隻以 **Node.js v22** 撰寫的 Discord bot，透過斜線指令從 **Foundry VTT (v12)** 讀取角色資料，並在 Discord 呈現角色卡、或以角色身分發言。

預設支援 **D&D 5e** 角色卡，並保留判斷／擴充其他系統的空間。

## 功能

| 指令 | 說明 |
| --- | --- |
| `/fvtt-view "fvtt連結" "角色名稱"` | 從指定 FVTT 連結讀取角色資料，解析並排版成 **Embed 角色卡** 輸出。 |
| `/fvtt-say "fvtt連結" "角色名稱" "訊息"` | 以 **webhook（tupper-box 式）**，用角色名稱＋頭像在當前頻道發言。 |

> 兩個指令的第一個欄位都是 **fvtt連結**，會原封不動傳入下方兩個接口的 `url` 參數，供你決定要如何連線／定位角色。

## 需求

- Node.js **v22** 以上。
- 一個 Discord 應用程式 / bot：
  - OAuth2 scopes：`bot` + `applications.commands`
  - Bot 權限：`Manage Webhooks`（`/fvtt-say` 需要）、`Send Messages`
- （選用）一個可供 bot 發文的頻道，用來上傳頭像圖片以取得 CDN 連結。

## 安裝

```bash
npm install
```

## 設定 `settings.cfg`

先複製範本再填入你的值：

```bash
cp settings.cfg.example settings.cfg
```

`settings.cfg` 採 `KEY=VALUE` 格式（`#` 開頭為註解），且已列入 `.gitignore`：

| 欄位 | 必填 | 說明 |
| --- | --- | --- |
| `DISCORD_TOKEN` | ✅ | Bot token。 |
| `CLIENT_ID` | ✅ | 應用程式 (client) id。 |
| `GUILD_ID` |  | 有值→指令註冊到該伺服器（即時生效）；留空→全域註冊（最長約 1 小時生效）。 |
| `FVTT_BASE_URL` |  | 解析角色圖片相對路徑用的基底網址，例如 `http://localhost:30000/`。 |
| `ASSET_CHANNEL_ID` |  | `/fvtt-say` 上傳頭像圖片以取得 `cdn.discordapp.com` 連結的頻道 id。 |

> `settings.cfg` 已列入 `.gitignore`，請勿將真實 token 提交到版本庫。

## 設定 `login-config.json`（FVTT 登入）

角色資料透過無頭瀏覽器登入 Foundry 取得。先複製範本再填入帳密：

```bash
cp login-config.example.json login-config.json
```

格式為陣列，每筆 `{ url, token, username, password }`：

- `url`：Foundry 網址；`"default"` 為找不到對應 url 時使用的預設登入。
- `username`：Foundry 的**使用者名稱**（登入頁下拉選單顯示的名稱，如 `GM`）。
- `password`：該使用者密碼。
- `token`：留空即可，登入成功後由程式自動寫入。

> `login-config.json` 含明文帳密，已列入 `.gitignore`，請勿提交。
>
> 需要系統 Chromium 相依函式庫；Ubuntu 可執行：
> `sudo apt-get install -y libasound2 libatk1.0-0 libatk-bridge2.0-0 libatspi2.0-0 libcairo2 libcups2 libgbm1 libpango-1.0-0 libxcomposite1 libxdamage1 libxfixes3 libxkbcommon0 libxrandr2`

## 接口

- [`app/fvttInterface.js`](app/fvttInterface.js) — `getActorByName(url, name)`：**已實作**。透過 [`app/fvtt-api/`](app/fvtt-api) 的無頭瀏覽器登入 Foundry、以 console 命令讀取角色 JSON，並自動處理 token 重用與過期重登。
- [`app/fvttImageInterface.js`](app/fvttImageInterface.js) — `getActorImage(url, name)`：**尚待實作**。依 FVTT 連結與角色名稱回傳**圖片檔**（`Buffer`、本機路徑字串，或 `{ data, name }`；無圖回 `null`）。此圖會由 [`app/avatarManager.js`](app/avatarManager.js) 上傳到 Discord 作為 `/fvtt-say` 的頭像。

## 執行

```bash
npm start
```

啟動時會自動註冊斜線指令並登入。

## 專案結構

```
/ (root)
├── main.js               # 進入點：載入設定、註冊斜線指令、路由 interaction、登入
├── settings.cfg          # KEY=VALUE 設定
├── package.json
├── README.md
├── ref/                  # 範例角色 JSON（dnd5e）
└── app/
    ├── config.js             # 解析 settings.cfg
    ├── fvttInterface.js      # 【接口】讀取角色 JSON（自行實作）
    ├── fvttImageInterface.js # 【接口】讀取角色圖片（自行實作）
    ├── systemDetector.js     # 判斷角色屬於哪個遊戲系統
    ├── avatarManager.js      # 上傳頭像取 CDN 連結、驗證、fallback
    ├── dnd5eHelpers.js       # dnd5e 共通計算（能力修正、等級、熟練加值…）
    ├── cards/
    │   ├── index.js          # renderCard()：依系統分派渲染器（擴充點）
    │   └── dnd5eCard.js      # dnd5e → Embed（排版模板集中於此，易調整）
    └── commands/
        ├── fvttView.js       # /fvtt-view 處理
        └── fvttSay.js        # /fvtt-say 處理
```

## 排版調整

`/fvtt-view` 角色卡的版面全部集中在 [`app/cards/dnd5eCard.js`](app/cards/dnd5eCard.js)：欄位以區塊組織，直接增刪／重排 `addFields(...)` 內容即可，不需動到其他檔案。

## 擴充其他遊戲系統

1. 在 [`app/systemDetector.js`](app/systemDetector.js) 加入該系統的判斷。
2. 在 `app/cards/` 新增一支渲染器（回傳 `EmbedBuilder`）。
3. 在 [`app/cards/index.js`](app/cards/index.js) 的 `RENDERERS` 註冊 `系統id → 渲染器`。

## 備註

匯出的 actor JSON 通常只含**來源資料**，衍生值（如最大 HP、最終 AC、能力修正、熟練加值）多為 `null`。本 bot 會自行計算能力修正、總等級與熟練加值；若 FVTT 即時資料已提供最大 HP 等欄位則會直接採用，缺值時以 `—` 呈現。
