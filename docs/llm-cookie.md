# LLM 自动获取蓝湖 Cookie 指南

这份指南写给 AI 助手。当用户没有提供 `LANHU_COOKIE`，而你又可以在用户的电脑上执行命令时，可以按下面的步骤打开浏览器、让用户登录蓝湖，然后自动提取 Cookie。

Cookie 等同于蓝湖账号的登录凭证。开始前先征得用户同意，并遵守文末的安全注意事项。

## 开始前

- 优先使用系统默认的 Chromium 系浏览器（Chrome、Edge、Brave 等）。如果默认浏览器是 Safari、Firefox 等不支持 CDP 的浏览器，先让用户确认改用哪个 Chromium 系浏览器。
- 使用独立的临时用户数据目录，不要复用用户正在使用的浏览器配置。
- 让浏览器只监听本机调试端口；完成后关闭浏览器并删除临时目录。
- 不要把 Cookie 写入仓库、日志、聊天记录或共享配置，只写入 MCP 客户端配置或当前会话的环境变量。

## 1. 找到默认浏览器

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

把结果对应到浏览器的可执行文件；如果无法确定，直接问用户平时用哪个 Chromium 系浏览器。

## 2. 用 CDP 模式打开蓝湖

启动浏览器时加上 `--remote-debugging-port=9222` 和独立的 `--user-data-dir`，并直接打开 <https://lanhuapp.com/web/>。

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

## 3. 让用户登录

告诉用户：「浏览器已经打开蓝湖，请在里面登录；登录后回复我。」

用户回复后，再确认登录状态。可以用 Playwright 连接 CDP，检查 `lanhuapp.com` 下是否已经有登录态 Cookie，或者页面是否已经进入项目列表：

```js
import { chromium } from 'playwright';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const context = browser.contexts()[0];
const cookies = await context.cookies();
const lanhuCookies = cookies.filter((cookie) => cookie.domain.endsWith('lanhuapp.com'));
console.log(`lanhu cookies: ${lanhuCookies.length}`);
```

如果没看到登录态，让用户确认登录是否完成，再重新检查。

## 4. 提取 Cookie

确认登录后，把 `lanhuapp.com` 及其子域名的 Cookie 拼成完整的 `Cookie` 请求头：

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

如果环境里没有 Playwright，也可以使用任意 CDP 客户端执行 `Network.getAllCookies` 或 `Storage.getCookies`，再按同样的方式筛选和拼接。

## 5. 写入配置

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

## 6. 清理并验证

关闭浏览器，删除临时用户数据目录，以及过程中产生的临时脚本。

最后调用 `listProjectImages`（或让客户端执行一次）确认能返回项目列表。如果失败，检查 Cookie 是否过期、是否包含 `lanhuapp.com` 子域名的 Cookie，或重新执行上面的登录流程。

## 安全注意事项

- Cookie 等同于账号登录凭证，只在用户本机的 MCP 配置或当前会话中使用。
- 不要回显、记录或上传完整的 Cookie。
- 调试端口只监听本机，用完立即关闭浏览器。
- 怀疑泄露时，让用户在蓝湖退出登录使旧会话失效，再重新获取。
