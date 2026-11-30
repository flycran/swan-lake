# LLM 自动获取蓝湖 Cookie 指南

这份指南写给 AI 助手。当用户没有提供 `LANHU_COOKIE` 时，按下面的顺序选择方案。

Cookie 等同于蓝湖账号的登录凭证。开始前先征得用户同意，并遵守文末的安全注意事项。

## 先选择方案

> **如果当前 Agent 环境已经提供非无头（可见）浏览器操作能力**，例如可见浏览器、computer use、浏览器自动化工具，直接用它在蓝湖完成登录并读取 Cookie，跳过下面的 CDP 步骤。这通常比手动启动 CDP 更可靠。

> **如果无法操作浏览器，或者 CDP 启动失败**，不要要求用户安装或切换浏览器。按用户当前默认浏览器的类型，引导用户手动获取 Cookie（方案 C）。为了装一个 MCP 让用户换浏览器是不合理的。

- 方案 A：Agent 自带浏览器能力（优先）
- 方案 B：CDP（仅 Chromium 系默认浏览器）
- 方案 C：手动获取（按默认浏览器）

## 方案 A：Agent 自带浏览器能力

1. 用环境提供的浏览器打开 <https://lanhuapp.com/web/>。
2. 让用户登录。
3. 用该工具提供的 Cookie / Storage 接口读取 `lanhuapp.com` 及其子域名的 Cookie，拼成 `name=value; name2=value2`。
4. 写入 `LANHU_COOKIE`（见「写入配置」）。

如果工具只能操作页面、读不到 HttpOnly Cookie，直接转方案 C，不要为了取 Cookie 去折腾 CDP。

## 方案 B：CDP（仅 Chromium 系默认浏览器）

先确认默认浏览器：

Linux：

```bash
xdg-settings get default-web-browser
```

macOS：

```bash
defaults read com.apple.LaunchServices/com.apple.launchservices.secure LSHandlers 2>/dev/null | grep -A2 'https'
```

Windows（PowerShell）：

```powershell
(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice').ProgId
```

如果是 Chrome、Edge、Brave 等 Chromium 系浏览器，可以尝试 CDP；如果是 Firefox、Safari 或其他浏览器，直接跳到方案 C，不要要求用户换浏览器。

启动浏览器时加上 `--remote-debugging-port=9222` 和独立的 `--user-data-dir`，并打开 <https://lanhuapp.com/web/>。

macOS（Chrome 示例）：

```bash
TMP_PROFILE="$(mktemp -d)"
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --remote-debugging-port=9222 \
  --user-data-dir="$TMP_PROFILE" \
  "https://lanhuapp.com/web/" &
```

Linux（Chrome 示例）：

```bash
TMP_PROFILE="$(mktemp -d)"
google-chrome \
  --remote-debugging-port=9222 \
  --user-data-dir="$TMP_PROFILE" \
  "https://lanhuapp.com/web/" &
```

Windows（PowerShell，Chrome 示例）：

```powershell
$profile = New-Item -ItemType Directory -Path (Join-Path $env:TEMP "swan-lake-cdp") -Force
& "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" `
  --remote-debugging-port=9222 `
  --user-data-dir="$($profile.FullName)" `
  "https://lanhuapp.com/web/"
```

Edge 把可执行文件换成 `msedge`，Brave 换成 `brave-browser`。启动后确认调试端口可用：

```bash
curl -s http://127.0.0.1:9222/json/version
```

让用户在弹出的浏览器里登录蓝湖。登录后用 Playwright 连接 CDP 提取 Cookie：

```js
import { chromium } from 'playwright';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const context = browser.contexts()[0];
const cookies = await context.cookies();
const cookieHeader = cookies
  .filter((cookie) => cookie.domain.endsWith('lanhuapp.com'))
  .map((cookie) => `${cookie.name}=${cookie.value}`)
  .join('; ');

// 不要打印 cookieHeader，直接写入 MCP 客户端配置或当前会话的环境变量。
process.env.LANHU_COOKIE = cookieHeader;
await browser.close();
```

如果 CDP 被浏览器策略拦截、端口连不上或无法提取，直接转方案 C，不要建议用户安装新浏览器。

## 方案 C：手动获取（按默认浏览器）

先问用户平时用哪个浏览器，再按对应步骤引导。不要让用户为了提取 Cookie 去安装或切换浏览器。

### Chrome / Edge / Brave

1. 打开 <https://lanhuapp.com/web/> 并登录。
2. 按 F12 打开开发者工具，切到 Network，刷新页面。
3. 点任一发往 `lanhuapp.com` 的请求，在 Request Headers 里找到 `Cookie`，复制完整值。
4. 写入 `LANHU_COOKIE`（见「写入配置」）。

### Firefox

1. 打开 <https://lanhuapp.com/web/> 并登录。
2. 按 F12 打开开发者工具，切到 Network，刷新页面。
3. 点任一发往 `lanhuapp.com` 的请求，在 Headers → Request Headers 里找到 `Cookie`，复制完整值。
4. 写入 `LANHU_COOKIE`（见「写入配置」）。

### Safari

1. 打开 <https://lanhuapp.com/web/> 并登录。
2. 如果没有「开发」菜单：Safari → 设置 → 高级 → 勾选「显示开发菜单」。
3. 选择「开发」→「显示 Web 检查器」，切到 Network，刷新页面。
4. 点任一发往 `lanhuapp.com` 的请求，在 Headers → Request 里找到 `Cookie`，复制完整值。
5. 写入 `LANHU_COOKIE`（见「写入配置」）。

如果请求列表为空，先刷新页面；仍然看不到 Cookie，就让用户确认是否已经登录，或换一个发往 `lanhuapp.com` 的请求。

## 写入配置

把提取到的值写到 MCP 客户端配置的 `env.LANHU_COOKIE`：

```json
{
  "mcpServers": {
    "swan-lake": {
      "command": "npx",
      "args": ["-y", "@swan-lake/mcp"],
      "env": {
        "LANHU_COOKIE": "<cookie>"
      }
    }
  }
}
```

Claude Code 可以直接注册：

```bash
claude mcp add swan-lake -e LANHU_COOKIE='<cookie>' -- npx -y @swan-lake/mcp
```

写入后重启 MCP 客户端。带真实 Cookie 的配置不要提交到版本库。

## 清理并验证

走了 CDP 方案时，关闭浏览器、删除临时用户数据目录，以及过程中产生的临时脚本；手动方案不需要清理。

最后调用 `listProjectImages`（或让客户端执行一次）确认能返回项目列表。如果失败，检查 Cookie 是否过期、是否包含 `lanhuapp.com` 子域名的 Cookie，或重新执行上面的登录流程。

## 安全注意事项

- Cookie 等同于账号登录凭证，只在用户本机的 MCP 配置或当前会话中使用。
- 不要回显、记录或上传完整的 Cookie。
- 走 CDP 时，调试端口只监听本机，用完立即关闭浏览器。
- 怀疑泄露时，让用户在蓝湖退出登录使旧会话失效，再重新获取。
