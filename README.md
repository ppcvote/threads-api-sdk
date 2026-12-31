# @mindthread/threads-api

[English](#english) | [繁體中文](#繁體中文)

---

## English

Unofficial Threads API SDK for Node.js / TypeScript. No runtime dependencies. Covers publishing, replies, insights, search, profiles, locations, mentions and tokens. Video and carousel posts are not covered yet.

Made by [MindThread](https://mindthread.tw).

### Install

```bash
npm install --allow-git=root github:ppcvote/threads-api-sdk
```

The package is not on the npm registry yet, so this installs it from GitHub and builds it on your machine. You need Node.js 18+ and git. npm 12 blocks git packages unless you pass `--allow-git=root`; older versions accept the flag too. npm 11 and 12 may also print a warning about the `prepare` script. The build has already run by then, so there is nothing to approve.

### Quick Start

To get a user ID and access token, create a Meta app and follow [Meta's getting started guide](https://developers.facebook.com/docs/threads/get-started/).

On Node.js 18+, save this as `quickstart.mjs` and run `node quickstart.mjs` after replacing the user ID, access token and image URL. The image must be publicly accessible. Use a token with the permissions listed below for each operation.

This example publishes real posts and a reply, then deletes the text post. The image post stays published.

```javascript
import { ThreadsClient } from '@mindthread/threads-api'

const client = new ThreadsClient({
  userId: 'your-threads-user-id',
  accessToken: 'your-long-lived-token',
})

// Publish a text post
const post = await client.publish('Hello from Threads API!')
console.log('Published:', post.id)

// Publish an image post
await client.publishImage('Check this out!', 'https://example.com/image.jpg')

// Reply to a post
await client.reply(post.id, 'Thanks for reading!')

// Get post insights
const insights = await client.getInsights(post.id)
console.log(`${insights.views} views, ${insights.likes} likes`)

// Delete a post
await client.delete(post.id)
```

### API Reference

#### `ThreadsClient`

| Method | Description | Required Permission |
|--------|-------------|-------------------|
| `publish(text)` | Publish a text post | `threads_content_publish` |
| `publishImage(text, imageUrl)` | Publish an image post | `threads_content_publish` |
| `publishWithLocation(text, locationId)` | Publish with location tag | `threads_content_publish` + `threads_location_tagging` |
| `reply(replyToId, text)` | Reply to a post/comment | `threads_content_publish` + `threads_manage_replies` |
| `delete(postId)` | Delete a post | `threads_delete` |
| `getInsights(postId)` | Get post metrics | `threads_manage_insights` |
| `getProfile()` | Get your profile | `threads_basic` |
| `getPublicProfile(username)` | Get a public profile (100+ followers) | `threads_profile_discovery` |
| `getUserPosts(username, limit?)` | Get a public profile's posts (100+ followers) | `threads_profile_discovery` |
| `search(query, options?)` | Search public posts | `threads_keyword_search` |
| `searchLocations(query)` | Search locations | `threads_location_tagging` |
| `getMentions(limit?)` | Get posts mentioning you | `threads_manage_mentions` |

Every call also needs `threads_basic`. To reply to someone else's post, your app also needs `threads_keyword_search` or `threads_manage_mentions`.

Until Meta approves your app for advanced access, you can only post for your app's Threads testers, `search` only covers your own posts, profile lookup only works for official accounts such as @meta, and location search always searches for "Menlo Park".

#### `ThreadsAuth` (Static Methods)

| Method | Description |
|--------|-------------|
| `exchangeCode(code, appId, appSecret, redirectUri)` | Exchange OAuth code for token |
| `exchangeForLongLived(shortToken, appSecret)` | Get 60-day long-lived token |
| `refreshToken(currentToken)` | Refresh before expiry |

### OAuth Flow

```typescript
import { ThreadsAuth } from '@mindthread/threads-api'

// 1. User authorizes → you get a code
// 2. Exchange code for short-lived token
const { access_token, user_id } = await ThreadsAuth.exchangeCode(
  code, APP_ID, APP_SECRET, REDIRECT_URI
)

// 3. Exchange for long-lived token (60 days)
const longLived = await ThreadsAuth.exchangeForLongLived(access_token, APP_SECRET)

// 4. Refresh before expiry
const refreshed = await ThreadsAuth.refreshToken(longLived.access_token)
```

### Post a Thread

```typescript
let last = await client.publish('1/3 First part')
for (const text of ['2/3 Second part', '3/3 Last part']) {
  last = await client.reply(last.id, text)
}
```

### Search & Discovery

```typescript
// Search public posts
const results = await client.search('typescript', {
  searchType: 'TOP',
  limit: 20,
})

// Look up a user
const profile = await client.getPublicProfile('meta')
console.log(`@${profile.username}: ${profile.follower_count} followers`)

// Get mentions
const mentions = await client.getMentions()
```

### Notes

- **Publishing takes a few seconds**: Threads prepares each post in a container before it can be published. The SDK checks the container after 3 seconds, then less often for up to 5 minutes, and only publishes once it is ready.
- **64-bit user IDs**: Threads user IDs exceed `Number.MAX_SAFE_INTEGER`. This SDK extracts them as strings to prevent precision loss.
- **Errors**: When Threads rejects a call, the SDK throws a `ThreadsApiError` with `status` and `code`. Code 190 means the access token is invalid.
- **No dependencies**: Uses native `fetch` (Node.js 18+).

### Before March 22, 2027

[Starting March 22, 2027](https://developers.facebook.com/docs/threads/changelog/), only public profiles of people 18 or older can use the Threads API. On that date Meta revokes existing access tokens and app installs for all other profiles, and those profiles can no longer authorize apps. Public 18+ profiles are unaffected and need no code changes.

If your app posts for other people:

- Ask people who are 18 or older and have a private profile to switch to public before that date. Those who [switch on or after March 22](https://help.instagram.com/225222310104065) have to connect your app again.
- Meta has not published which error these calls will return. Show your users the error message instead of retrying in a loop.

### Skip the OAuth and scheduling work

If you would rather not run your own Meta app, tokens and scheduler, [MindThread](https://mindthread.tw/developers) does that part. Sign up, connect your Threads account, then add its MCP server to your AI agent. In Claude Code:

```bash
claude mcp add --transport http mindthread https://mindthread.tw/api/mcp
claude mcp login mindthread
```

Setup for ChatGPT, Cursor and other clients is in [mindthread-mcp](https://github.com/ppcvote/mindthread-mcp#connect-your-app).

---

## 繁體中文

非官方 Threads API SDK，支援 Node.js / TypeScript，執行時不需要其他套件。涵蓋發文、回覆、成效、搜尋、個人檔案、地點、提及和權杖。影片和輪播貼文目前還不支援。

由 [MindThread](https://mindthread.tw) 製作。

### 安裝

```bash
npm install --allow-git=root github:ppcvote/threads-api-sdk
```

這個套件還沒上 npm，所以這行會從 GitHub 安裝，並在你的電腦上編譯。你需要 Node.js 18 以上和 git。npm 12 預設不裝 git 來源的套件，要加 `--allow-git=root`；舊版加了也能用。npm 11 和 12 可能會跳出 `prepare` 腳本的警告，這時已經編譯好了，不用另外核准。

### 快速開始

使用者 ID 和存取權杖要先建立 Meta 應用程式才拿得到，步驟在 [Meta 的入門說明](https://developers.facebook.com/docs/threads/get-started/)。

請使用 Node.js 18 以上版本，將以下程式存成 `quickstart.mjs`。填入你的 Threads 使用者 ID、存取權杖和可公開存取的圖片網址，確認權杖具備下表各操作所需的權限，再執行 `node quickstart.mjs`。

這個範例會實際發文和回覆，最後只會刪除文字貼文，圖片貼文會保留。

```javascript
import { ThreadsClient } from '@mindthread/threads-api'

const client = new ThreadsClient({
  userId: '你的 Threads 用戶 ID',
  accessToken: '你的長期 Token',
})

// 發布文字貼文
const post = await client.publish('Hello from Threads API!')
console.log('已發布:', post.id)

// 發布圖片貼文
await client.publishImage('看看這個！', 'https://example.com/image.jpg')

// 回覆貼文
await client.reply(post.id, '感謝閱讀！')

// 取得貼文數據
const insights = await client.getInsights(post.id)
console.log(`${insights.views} 次觀看, ${insights.likes} 個讚`)

// 刪除貼文
await client.delete(post.id)
```

### API 參考

#### `ThreadsClient`

| 方法 | 說明 | 需要的權限 |
|------|------|-----------|
| `publish(text)` | 發布文字貼文 | `threads_content_publish` |
| `publishImage(text, imageUrl)` | 發布圖片貼文 | `threads_content_publish` |
| `publishWithLocation(text, locationId)` | 帶地點標記發文 | `threads_content_publish` + `threads_location_tagging` |
| `reply(replyToId, text)` | 回覆貼文/留言 | `threads_content_publish` + `threads_manage_replies` |
| `delete(postId)` | 刪除貼文 | `threads_delete` |
| `getInsights(postId)` | 取得貼文數據 | `threads_manage_insights` |
| `getProfile()` | 取得自己的個人檔案 | `threads_basic` |
| `getPublicProfile(username)` | 取得公開個人檔案（粉絲 100 人以上） | `threads_profile_discovery` |
| `getUserPosts(username, limit?)` | 取得公開個人檔案的貼文（粉絲 100 人以上） | `threads_profile_discovery` |
| `search(query, options?)` | 搜尋公開貼文 | `threads_keyword_search` |
| `searchLocations(query)` | 搜尋地點 | `threads_location_tagging` |
| `getMentions(limit?)` | 取得提及你的貼文 | `threads_manage_mentions` |

每個方法都還需要 `threads_basic`。要回覆別人的貼文，你的應用程式還要有 `threads_keyword_search` 或 `threads_manage_mentions`。

在 Meta 核准你的應用程式取得進階存取權之前，只能替應用程式的 Threads 測試人員發文，`search` 只會找到你自己的貼文，個人檔案查詢只限 @meta 這類官方帳號，地點搜尋一律會搜「Menlo Park」。

#### `ThreadsAuth`（靜態方法）

| 方法 | 說明 |
|------|------|
| `exchangeCode(code, appId, appSecret, redirectUri)` | OAuth 授權碼換 Token |
| `exchangeForLongLived(shortToken, appSecret)` | 換取 60 天長期 Token |
| `refreshToken(currentToken)` | 到期前刷新 Token |

### OAuth 流程

```typescript
import { ThreadsAuth } from '@mindthread/threads-api'

// 1. 用戶授權後，你會收到一個 code
// 2. 用 code 換短期 Token
const { access_token, user_id } = await ThreadsAuth.exchangeCode(
  code, APP_ID, APP_SECRET, REDIRECT_URI
)

// 3. 換取長期 Token（60 天有效）
const longLived = await ThreadsAuth.exchangeForLongLived(access_token, APP_SECRET)

// 4. 到期前刷新
const refreshed = await ThreadsAuth.refreshToken(longLived.access_token)
```

### 發串文

```typescript
let last = await client.publish('1/3 第一段')
for (const text of ['2/3 第二段', '3/3 最後一段']) {
  last = await client.reply(last.id, text)
}
```

### 搜尋與探索

```typescript
// 搜尋公開貼文
const results = await client.search('typescript', {
  searchType: 'TOP',
  limit: 20,
})

// 查詢公開個人檔案
const profile = await client.getPublicProfile('meta')
console.log(`@${profile.username}：${profile.follower_count} 位粉絲`)

// 取得提及你的貼文
const mentions = await client.getMentions()
```

### 注意事項

- **發文需要幾秒**：Threads 會先把貼文放進容器處理，好了才能發布。SDK 會在 3 秒後檢查一次，還沒好就拉長間隔再查，最多等 5 分鐘，確定好了才發布。
- **64 位元用戶 ID**：Threads 的用戶 ID 超過 `Number.MAX_SAFE_INTEGER`。本 SDK 以字串形式提取，避免精度損失。
- **錯誤**：Threads 拒絕請求時，SDK 會丟出 `ThreadsApiError`，帶有 `status` 和 `code`。代碼 190 表示存取權杖無效。
- **零依賴**：使用原生 `fetch`（需 Node.js 18+）。

### 2027 年 3 月 22 日之前

[2027 年 3 月 22 日起](https://developers.facebook.com/docs/threads/changelog/)，只有公開、年滿 18 歲的 Threads 個人檔案能使用 Threads API。Meta 會在當天撤銷其他個人檔案現有的權杖和應用程式連結，這些個人檔案之後也不能再授權應用程式。公開且年滿 18 歲的不受影響，程式也不用改。

如果你的應用程式替別人發文：

- 請年滿 18 歲、個人檔案不公開的使用者，在這天之前改成公開。[當天或之後才改的](https://help.instagram.com/225222310104065)，要重新連結你的應用程式。
- Meta 還沒公布到時會回什麼錯誤。請把錯誤訊息顯示給使用者看，不要一直重試。

### 不想自己管授權和排程

不想自己申請 Meta 應用程式、管權杖和排程，可以用 [MindThread](https://mindthread.tw/developers)。註冊並連結你的 Threads 帳號，再把 MCP 伺服器加進你的 AI 助理。以 Claude Code 為例：

```bash
claude mcp add --transport http mindthread https://mindthread.tw/api/mcp
claude mcp login mindthread
```

ChatGPT、Cursor 等其他工具的接法在 [mindthread-mcp](https://github.com/ppcvote/mindthread-mcp#connect-your-app)。

---

## License

MIT - Made with pragmatism by [MindThread](https://mindthread.tw)
