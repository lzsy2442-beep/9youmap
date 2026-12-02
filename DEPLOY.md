# 部署步骤

目标：Cloudflare Workers（`worker/index.js`）+ Workers Assets（`dist/`）+ D1（`jiuyoumap`）。

这台机器的情况：**node 不在 PATH 里**，wrangler 是装在项目内的（`node_modules/wrangler`）。
所以所有命令都通过仓库根目录的 `deploy.cmd` 走，不用记长路径。

---

## 一、第一次部署（只做一次）

### 1. 登录 Cloudflare

```bat
cd /d E:\9友地图
deploy.cmd login
```

会打开浏览器，点 **Allow**。看到 `Successfully logged in` 就好了，凭据存在
`%USERPROFILE%\.wrangler\config\default.toml`，以后不用再登。

> 如果浏览器没弹出，终端里会打印一条 `https://dash.cloudflare.com/oauth2/auth?...` 的链接，手动打开即可。
> 打开期间不要关掉命令窗口——它在本机 `127.0.0.1:8976` 等回调。

登录后确认：

```bat
deploy.cmd dry
```

末尾出现 `--dry-run: exiting now.` 就说明打包、绑定、配置都正常。

### 2. 数据库（已经有 `database_id`，通常不用重建）

`wrangler.jsonc` 里已经写好：

```jsonc
"d1_databases": [{ "binding": "DB", "database_name": "jiuyoumap", "database_id": "72f0345f-…" }]
```

建表有两套办法，任选：

- **自动**：Worker 首次请求会自己跑 `schema.sql`（`worker/data-schema.js` 里内置了建表语句）
- **手动**：`wrangler d1 execute jiuyoumap --remote --file=worker/schema.sql`

### 3. 密钥

`wrangler.jsonc` 的 `vars` 里已经有 `TDT_TK`、`ADMIN_EMAIL`、`MAIL_FROM`、`ALIYUN_DM_ACCOUNT`、`ALIYUN_DM_AK_ID`。
**还差两个不能进代码库的**：

```bat
node_modules\wrangler\bin\wrangler.js
```
—— 上面这行只是提醒 wrangler 在哪。实际用：

```bat
deploy.cmd deploy
```
如果发信报错，说明缺密钥，补上：

```bash
# 用 DSH 自带的 node 跑（没有全局 wrangler）
"C:\Users\luzhao\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" ^
  node_modules\wrangler\bin\wrangler.js secret put ALIYUN_DM_AK_SECRET
```

需要补的：`ALIYUN_DM_AK_SECRET`（阿里云发信），如果换 SMTP 还要 `SMTP_PASS`。

---

## 二、每次上线

```bat
cd /d E:\9友地图

rem 1) 生成 worker 内嵌数据 + 干净 dist/
deploy.cmd build

rem 2) 自检（可选但建议）
deploy.cmd dry

rem 3) 部署
deploy.cmd deploy
```

`deploy.cmd build` 做两件事：

- `scripts/build-worker-assets.mjs`：把 `server/regions.json`、`docs/legal/*.md`、`worker/schema.sql`
  打包成 `worker/data-*.js`（改了法务文本或行政区划就必须重跑）
- `scripts/prep-deploy.mjs`：`public/` → `dist/`，**跳过 `public/tiles/` 和 `_` 开头的临时页**

正常输出：

```
dist/ 就绪：25 个文件，1.34 MB
```

**如果体积变成 7 MB 以上，说明瓦片混进去了**，检查 `prep-deploy.mjs` 的排除规则。

> 注意：`wrangler.jsonc` 的 `assets.directory` 必须是 `./dist`，不是 `./public`。
> 指向 `./public` 会把 1100 多块本地瓦片一起传上去。

---

## 三、上线后自检（5 分钟）

1. 打开 `https://jiuyoumap.top`，顶栏显示「主题 昼 | 夜」，默认按时间自动选。
2. 点「天地图」，底图要出来。**空白纸 = 瓦片 403**，去查天地图控制台的域名白名单（要有 `jiuyoumap.top` 和 `www.jiuyoumap.top`，Key 类型必须是「浏览器端」）。
3. 滚轮放大 4 格到城市级，路网 / 区界 / 地名都在；夜版同样清楚，只是压暗。
4. 点左侧「雷达」：右侧栏贴右边缘、整条高度；缩放控件在它左边，间距约 48px，不重叠。
5. 打开「公告」「条款」：暗底/纸底跟主题一致，没有白闪。
6. 手机开一次：底部导航 + 面板抽屉正常。

出问题时最快的验证：`https://jiuyoumap.top/api/health` 应返回 `{"ok":true,"runtime":"worker"}`。

---

## 四、回滚

| 粒度 | 做法 |
|---|---|
| 只是配色不对 | 打开 `?theme=classic`（顶栏结构还是新的，只回配色） |
| 某一批样式有问题 | 从 `backups/public-before-*/` 拷回 `public/css`、`public/js`、`public/index.html`，重新 `deploy.cmd build && deploy.cmd deploy` |
| 完全回到改版前 | 拷回 `backups/public-before-theme-*/` 全部文件，删 `theme.css`、`topbar.css`、`refine.css`、`theme.js`、`geo*.js` |

Cloudflare 侧也可以直接回滚版本：控制台 → Workers → `jiuyoumap` → Deployments → 选上一版 → Rollback。

---

## 五、版本号（改完必做）

`index.html` 里每个 css/js 都带 `?v=`：

```
/css/theme.css?v=20261201l
/css/topbar.css?v=20261201l
/css/refine.css?v=20261201l
/js/theme.js?v=20261201l
/js/app.js?v=20261201l
```

**改完这些文件必须同时改版本号**，否则浏览器会继续用缓存里的旧文件——表现就是"我这边改好了，你那边还是老样子"。

`map.js` 是模块 import，路径里没有版本参数，靠 `server`/Cloudflare 的 `no-cache` 重新校验。如果线上还看到旧的星图逻辑，把 import 路径也加上版本号。

---

## 六、常见问题

**`deploy.cmd` 报"找不到 node"**
改 `deploy.cmd` 顶部的 `NODE=`，指向你自己的 `node.exe`。

**`wrangler deploy` 报 authentication error**
重新 `deploy.cmd login`。

**部署成功但页面没变**
九成是浏览器缓存：`Ctrl+Shift+R`，或确认版本号改过了。

**底图空白**
先看 `https://jiuyoumap.top/api/health` 是否正常；正常的话就是天地图白名单/Key 类型问题。
本机 `127.0.0.1` 不在白名单里（正常），本地开发走 `server/index.js` 的 `/tiles/` 代理，不需要加白名单。

**上传体积很大**
`assets.directory` 还指着 `./public`，或 `public/tiles/` 没被排除。

---

## 八、Worker 名字（踩过一次）

线上 `jiuyoumap.top` 绑在 **`9youmap`** 这个 Worker 上，不是 `jiuyoumap`。
`wrangler.jsonc` 的 `"name"` 必须是 `9youmap`，否则会部署出一个**新的空 Worker**，
域名还指着老的那个——表现就是"部署成功了，但网站还是旧的"。

以后改配置时不要动这个字段。
