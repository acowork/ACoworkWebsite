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
  CF -.->|"browser_download_url"| GH["GitHub Releases"]
  ESA -.->|"MIRROR_BASE 改写"| OSS["OSS + CDN 安装包镜像"]
  GH -.->|"发布 workflow 同步"| OSS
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

## 4. 安装包镜像（国内站真正的卡点）

托管 HTML 只解决首屏；`browser_download_url` 指向 GitHub 时，国内下 100 MB+
安装包仍会超时，转化照样死。方案：OSS 存原包 + CDN 分发，函数按 Host 改写链接。

- 发布 workflow 加一步：release 发布后用 `ossutil cp` 把 assets 同步到 bucket（`releases/<tag>/<file>`）。
- 函数变量：`MIRROR_BASE=https://dl.acowork.cn`（只配在 `.cn` 侧；`.ai` 不配即走 GitHub）。
- 代码侧已就绪：`edge/release.js` 的 `downloadUrl()` 判断 host 以 `.cn` 结尾且 `MIRROR_BASE` 存在时改写。

成本锚点（2026 年公开报价，下单前需核官网）：

| 项 | 单价 | 1000 次/月 × 120 MB ≈ 120 GB |
|---|---|---|
| OSS 标准存储 | ~0.09 元/GB/月（100GB 包年 ~99.9 元） | 忽略不计 |
| OSS 公网直下 | 忙时 0.5 元/GB | ~60 元/月 ❌ 别这么跑 |
| CDN 流量包 | 1TB/年 ~126 元（内地通用） | **~10 元/月** ✅ |

结论：OSS 只做源，下行一律走 CDN/ESA 回源（回源流量 0.15 元/GB）。

## 5. 两站差异（已实现，全部在部署期解析，运行期无分支）

| 差异 | 做法 |
|---|---|
| canonical | `index.html` 写死 `.ai`，`scripts/deploy.mjs` 在 stage 时按 target 改写成 `https://acowork.cn/`（esa）或保持 `.ai`（cf）。hreflang 三行两边一致，声明的是互指关系不是当前页 |
| ICP 备案号 | 源文件里 `hidden`；esa 产物去掉 `hidden`，保证备案号出现在**服务端 HTML**里而不是等 JS——监管与爬虫都要能看到 |
| GitHub star 取数 | `main.js` 在 `.cn` host 下直接跳过 `api.github.com`（国内会挂住，且它只影响 GitHub 图标的 title） |
| 默认语言 | 未改：现有 pre-paint 逻辑已按 `navigator.languages` 命中 `zh` → `zh-CN`，国内访客默认就是中文；如需强制 `.cn` 恒为中文再说 |
| 外链 | `hub.acowork.ai` / `gallery.acowork.ai` 在国内可达性未测，必要时给它们 `.cn` 别名并在 stage 时一并改写 |

## 6. 待办

- [ ] 发布 workflow（ACowork 仓库）加 OSS 同步步骤：release 后用 `ossutil cp` 把 assets 传到 bucket 的 `releases/<tag>/`，失败必须让 workflow 红
- [ ] ESA 侧配函数变量 `MIRROR_BASE`、`GITHUB_TOKEN`
- [ ] `acowork.cn` 的 DNS 与备案主体核对（备案号：沪ICP备2026066420号 / 上海创科信智能科技有限公司）

## 7. 验收清单

- [ ] `curl -I https://acowork.cn/` → 200、nosniff、HSTS、证书有效
- [ ] `curl -s https://acowork.cn/ | grep -E 'canonical|footer__icp'` → canonical 是 `.cn` 且备案号**没有** `hidden`
- [ ] `curl -s https://acowork.ai/ | grep -E 'canonical|footer__icp'` → canonical 是 `.ai` 且备案号带 `hidden`
- [ ] `curl -s https://acowork.cn/api/release | jq '.version, .downloads.desktop["windows-msi"]'` → 镜像域名
- [ ] `curl -sI <镜像URL>` → 200、`Content-Length` 与 GitHub 一致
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
| OSS 镜像与 GitHub release 漂移 | 同步失败必须让发布 workflow 红；`MIRROR_BASE` 未配时自动回落 GitHub |
