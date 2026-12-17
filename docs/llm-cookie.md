# LLM 自动获取蓝湖 Cookie 指南

用户没有提供 `LANHU_COOKIE` 时，按本文获取。Cookie 等同于蓝湖账号的登录凭证，开始前先征得用户同意，只在用户本机使用，不要写入仓库、日志或回复。

## 选择方案

1. 当前环境有可见浏览器或 computer use 能力 → **方案 A**
2. 没有浏览器能力，但能启动带调试端口的 Chromium 系浏览器 → **方案 B**
3. 以上都不可行 → **方案 C**，引导用户手动获取

目标站点：<https://lanhuapp.com/web/>。需要的是 `lanhuapp.com` 及其子域名的全部 Cookie，拼成 `name=value; name2=value2`。

## 方案 A：Agent 自带浏览器能力

1. 用环境提供的浏览器打开蓝湖，让用户登录。
2. 用该工具的 Cookie / Storage 接口读取 Cookie 并拼接。
3. 写入配置（见文末）。

工具只能操作页面、读不到 HttpOnly Cookie 时，转方案 C。

## 方案 B：CDP

先确认默认浏览器是 Chrome / Edge / Brave 等 Chromium 系（Linux：`xdg-settings get default-web-browser`，macOS：`defaults read com.apple.LaunchServices/com.apple.launchservices.secure LSHandlers`，Windows：注册表 `HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice` 的 `ProgId`）。Firefox / Safari 直接转方案 C。

用独立用户目录和调试端口启动浏览器并打开蓝湖，让用户登录：

```bash
TMP_PROFILE="$(mktemp -d)"
google-chrome --remote-debugging-port=9222 --user-data-dir="$TMP_PROFILE" "https://lanhuapp.com/web/" &
curl -s http://127.0.0.1:9222/json/version   # 确认端口可用
```

登录后用 Playwright 连接提取：

```js
import { chromium } from 'playwright';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const cookies = await browser.contexts()[0].cookies();
const cookieHeader = cookies
  .filter((cookie) => cookie.domain.endsWith('lanhuapp.com'))
  .map((cookie) => `${cookie.name}=${cookie.value}`)
  .join('; ');
process.env.LANHU_COOKIE = cookieHeader;
await browser.close();
```

用完关闭浏览器并删除临时目录。

## 方案 C：手动获取

先问用户用哪个浏览器。通用步骤：登录蓝湖 → 打开开发者工具的 Network → 刷新 → 任选一个发往 `lanhuapp.com` 的请求 → 复制 Request Headers 里完整的 `Cookie` 值。Safari 需要先在「设置 → 高级」里勾选「显示开发菜单」。

请求列表为空时让用户刷新页面；仍然没有 Cookie 时确认是否已登录。

## 写入配置

把提取到的值写到 MCP 客户端配置的 `env.LANHU_COOKIE`：

```json
{
  "mcpServers": {
    "swan-lake": {
      "command": "npx",
      "args": ["-y", "@swan-lake/mcp@latest"],
      "env": { "LANHU_COOKIE": "<cookie>" }
    }
  }
}
```

Claude Code：

```bash
claude mcp add swan-lake -e LANHU_COOKIE='<cookie>' -- npx -y @swan-lake/mcp
```

写入后重启 MCP 客户端，调用 `listTeams` 验证。失败时检查 Cookie 是否过期、是否包含 `lanhuapp.com` 子域名的 Cookie，或重新登录。

## 安全

- Cookie 只保存在用户本机的 MCP 配置或当前会话中。
- CDP 调试端口只监听本机，用完立即关闭。
- 怀疑泄露时，让用户在蓝湖退出登录使旧会话失效。
