# 单仓库 · 双边缘部署（acowork.ai / acowork.cn）

一份代码，两个边缘：国际站在 Cloudflare Pages，国内站在阿里云 ESA。两边都从
同一个 `dist/` 产物部署，`/api/release` 的逻辑只有一份（`edge/release.js`），
平台差异收在两个 5 行入口里。

```mermaid
flowchart LR
  R["GitHub 仓库 acowork/ACoworkWebsite"] -->|"push main"| S["scripts/deploy.mjs → dist/"]
  S -->|"node scripts/deploy.mjs cf"| CF["Cloudflare Pages"]
  S -->|"node scripts/deploy.mjs esa"| ESA["阿里云 ESA 函数和 Pages"]
  CF -->|"acowork.ai"| U1["海外访客"]
  ESA -->|"acowork.cn"| U2["中国大陆访客"]
  CF -.->|"直链"| GH["GitHub Releases"]
  ESA -.->|"直链（GITHUB_PROXY 留空）"| GH
```

## 1. 仓库改动（本次已落）

| 文件 | 作用 |
|---|---|
| `edge/release.js` | 共享逻辑：抓 GitHub latest release、按 `data-dl-key` 归类、产出 JSON。无平台专有 API |
| `edge/cf.js` | Cloudflare 入口：`env.ASSETS` 兜静态、传 `caches.default` |
| `edge/esa.js` | ESA 入口：`fetch(request, context, env)` 参数序不同、无 Cache API（靠 `s-maxage` + 缓存规则） |
| `esa.jsonc` | ESA 配置：`entry=./edge/esa.js`、`edgeFunctionFirst=["/api/*"]`、`assets.directory=./dist` |
| `wrangler.jsonc` | `main` 改指 `./edge/cf.js`；资源目录仍是仓库根（Cloudflare 读 `.assetsignore`） |
| `scripts/deploy.mjs` | `esa` 先按 `.assetsignore` 生成 `dist/`（ESA 没有 ignore 文件）再调 `esa-cli`；`cf` 直接 `wrangler deploy`，无需暂存 |
| `.assetsignore` | 补 `logs/`、`edge/`、`scripts/`、`deploy/`、`esa.jsonc`（原先 `logs/` 漏了，会被公网可见） |
| `index.html` | 头部 canonical + 3 条 hreflang；页脚 `footer__icp` 备案号行（源文件默认 `hidden`） |
| `main.js` | 按 host 判定 `.cn`：跳过 `api.github.com` star 取数、兜底显示备案号 |
| `styles.css` | `.footer__icp` 样式 |
| `worker.js` | 变成一行 re-export 垫片（Cloudflare 后台的构建配置可能仍写着这个入口，删掉会让下次部署断），逻辑迁至 `edge/` |

`node scripts/deploy.mjs cf --dry` 当前产出 24 个文件 / 734 KB。

## 2. 站点接入（实际走的 CNAME，NS 被控制台挡住）

1. ESA 控制台开通「边缘安全加速」→ 选套餐（免费版仅 1 站点、无 SLA，正式建议基础版）。
2. 站点管理 › 新增站点：`acowork.cn`，加速区域**中国内地**。
3. **接入方式选 CNAME，不要选 NS。** 域名注册在万网、当前 NS 是 `dns13/dns14.hichina.com`，
   而 ESA 分配的 NS 是 `*.ns.atrustdns.com`（同属阿里）——域名控制台的「修改 DNS 服务器」
   弹窗会判定"当前已是阿里云 DNS，无需修改"，把提交当成空操作，确定键置灰。
   已开工单要求协助切 NS；切通后可平滑迁到 NS 接入，代码侧零改动。
4. 归属验证：云解析加 `TXT`，主机记录 `_esaauth`，记录值粘控制台给的 `verify_xxx`
   （每个账号不同，必须用控制台显示的，不能手打）→ 回 ESA 点验证。**已通过。**
5. Pages › 域名管理 › 添加 `www.acowork.cn` → 复制该域名**专属**的 CNAME 目标
   （ESA 每域名生成唯一值，不可复用）。
6. 云解析加两条：`www` → CNAME 指向第 5 步的值；`@` → 显性 URL 跳转
   `https://www.acowork.cn/`（裸域不能 CNAME，这是标准解法）。
7. SSL/TLS › 开边缘证书（CNAME 接入下 DCV 若不能自动通过，按提示补验证记录）+ 强制 HTTPS。
8. 规则引擎/HTTP 响应头：`X-Content-Type-Options: nosniff`（`_headers` 只对 CF 生效）。

顺序是硬约束：**站点激活 → 建 Pages → 绑域名**。Pages 的域名绑定只接受已接入的站点。

## 3. 部署与回滚

两条路产出**同一个** `dist/`，不会有两份"什么算公开"的定义：

| 方式 | 命令/配置 | 何时用 |
|---|---|---|
| 控制台导入 GitHub | 导入 `acowork/ACoworkWebsite`，生产分支 `main`，Node.js 20+；`esa.jsonc` 里 `buildCommand: node scripts/deploy.mjs stage`、`installCommand: ""` | 日常 push 自动上线 |
| 本地 CLI | `node scripts/deploy.mjs esa [--env staging]` | 构建机拉 GitHub 超时、或要发紧急修复 |

**导入前必须先 push**：云构建读的是远端仓库，`esa.jsonc` / `scripts/` / `edge/` 没上去就会失败。
`dist/` 被 gitignore 是故意的——它是产物，由 `stage` 在构建机或本地现生成。

国际站仍是 `node scripts/deploy.mjs cf`（等价于 `wrangler deploy`，Cloudflare 自己读 `.assetsignore`，无暂存步骤）。

首次用 CLI 需 `npx esa-cli login`（AccessKey，RAM 用户挂 `AliyunESAFullAccess` 或收敛到函数相关权限）。
灰度/回滚：`npx esa-cli deployments list` + `--versions v1:80,v2:20`。

## 4. 安装包下载（国内站真正的卡点）

托管 HTML 只解决首屏；`browser_download_url` 指向 GitHub 时，国内下 100 MB+
安装包仍会超时，转化照样死。

**2026-12 决定：不自建 OSS + CDN 镜像，改走 GitHub 加速前缀。**
理由：CDN 流量包虽只有 ~10 元/月（1TB/年 ~126 元），但要把 release 产物同步进
bucket、维护同步流水线、还要盯 OSS 与 release 漂移，为了一个还没量化的下载量
先建一套基础设施不划算。等下载量真的上来了再换 `MIRROR_BASE`。

代码侧两条路都已就绪（`edge/release.js` 的 `downloadUrl()`，只在 `.cn` host 生效）：

| 函数变量 | 用法 | 状态 |
|---|---|---|
| `GITHUB_PROXY` | 前缀加速：`<GITHUB_PROXY>/https://github.com/...` | **暂不配**（2026-12 决定），留空即 GitHub 直链 |
| `MIRROR_BASE` | 自有镜像：`<base>/releases/<tag>/<name>`，优先级高于上者 | 暂不配 |

两者都不配时自动回落 GitHub 直链（`.ai` 侧永远如此）。

注意两点，都是这条路的代价：

- **安装包经第三方中转**：加速站能看见、也能替换传输的内容。release 里有
  `SHA256SUMS.txt`，但页面没展示校验值——要上加速站，建议先把 sha256 显示在
  下载卡片上，否则用户没有校验手段。
- **桌面端 App 内仍是 GitHub 直连**（`core/acowork-core/src/update/bundle.rs` 的
  `RELEASE_BASE` 是常量），所以加速只覆盖浏览器下载，覆盖不到 App 内更新。

## 5. 两站差异（已实现，全部在部署期解析，运行期无分支）

| 差异 | 做法 |
|---|---|
| canonical | `index.html` 写死 `.ai`，`scripts/deploy.mjs` 在 stage 时按 target 改写成 `https://acowork.cn/`（esa）或保持 `.ai`（cf）。hreflang 三行两边一致，声明的是互指关系不是当前页 |
| ICP 备案号 | 源文件里 `hidden`；esa 产物去掉 `hidden`，保证备案号出现在**服务端 HTML**里而不是等 JS——监管与爬虫都要能看到 |
| GitHub star 取数 | `main.js` 在 `.cn` host 下直接跳过 `api.github.com`（国内会挂住，且它只影响 GitHub 图标的 title） |
| 默认语言 | 未改：现有 pre-paint 逻辑已按 `navigator.languages` 命中 `zh` → `zh-CN`，国内访客默认就是中文；如需强制 `.cn` 恒为中文再说 |
| 外链 | `hub.acowork.ai` / `gallery.acowork.ai` 在国内可达性未测，必要时给它们 `.cn` 别名并在 stage 时一并改写 |

## 6. 待办

- [x] ESA 侧函数变量 `GITHUB_TOKEN`；`GITHUB_PROXY` 与 `MIRROR_BASE` 均留空（国内下载暂走 GitHub 直链）
- [ ] `acowork.cn` 的 DNS 与备案主体核对（备案号：沪ICP备2026066420号 / 上海创科信智能科技有限公司）

## 7. 验收清单

- [ ] `curl -I https://acowork.cn/` → 200、nosniff、HSTS、证书有效
- [ ] `curl -s https://acowork.cn/ | grep -E 'canonical|footer__icp'` → canonical 是 `.cn` 且备案号**没有** `hidden`
- [ ] `curl -s https://acowork.ai/ | grep -E 'canonical|footer__icp'` → canonical 是 `.ai` 且备案号带 `hidden`
- [x] `curl -s https://acowork.cn/api/release | jq '.version, .downloads.desktop["windows-msi"]'` → GitHub 直链（当前预期值）
- [ ] `https://acowork.ai/api/release` 仍返回 GitHub 直链（回归）
- [ ] 大陆多地测速（bootcss/itdog）首屏 < 1.5s；移动/联通/电信均可达
- [ ] 手机访问自动选中 Windows/macOS 按钮；切换平台后 localStorage 记住
- [ ] push 一次 main：CF 与 ESA 各自自动部署成功

## 8. 风险

| 风险 | 处置 |
|---|---|
| ESA 免费版无 SLA、限速、无工单 | 生产买基础版；CF 侧保持全量可用作为兜底 |
| Pages 单项目 2000 文件上限 | 当前 24，`deploy.mjs` 在 >1500 时告警 |
| 边缘函数子请求 ≤4、代码 ≤4MB | 只 1 次 GitHub 调用，余量充足 |
| `.cn` 备案主体与实际域名不符 | 接入前核对备案后台的域名列表 |
| 第三方加速站可用性/篡改 | 未配 `GITHUB_PROXY` 即回落 GitHub 直链（改一个变量即可回滚）；下载卡片展示 sha256 让用户可校验 |
