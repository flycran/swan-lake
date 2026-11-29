# 发布流程

发布由 tag 驱动：推送 `v*` tag 后，`.github/workflows/release.yml` 会完整校验、构建、发布到 npm，并创建 GitHub Release。

发布使用 npm **Trusted Publishing**（OIDC），workflow 不读取 `NPM_TOKEN`。npm 正在逐步限制绕过 2FA 的长期 token 发布，推荐尽早迁移到 OIDC。

## 一次性准备

1. **npm 包权限**：npm 账号需要有 `@swan-lake` scope 的发布权限（组织成员或包维护者）。若该 scope 尚不存在，需要先在 npm 创建组织。包名固定为 `@swan-lake/mcp`。
2. **首次发布（bootstrap）**：Trusted Publishing 只能为已存在的包配置。`@swan-lake/mcp` 尚未发布时，先在本机完成一次发布：

   ```bash
   npm login --registry=https://registry.npmjs.org
   bun install --frozen-lockfile
   bun run release:verify
   npm publish --access public --registry=https://registry.npmjs.org
   ```

   首次 bootstrap 发布不带 provenance。发布成功后可以继续用 `v0.1.0` tag 触发 workflow：workflow 检测到版本已存在时会跳过 npm 发布，只补建 GitHub Release。后续版本由 CI 通过 OIDC 发布。

3. **配置 Trusted Publishing**：在 npmjs.com 打开该包的 Settings → Trusted publishing，添加 GitHub Actions：
   - Organization or user：`flycran`
   - Repository：`swan-lake`
   - Workflow filename：`release.yml`
   - Environment：留空。如果填写了 environment，workflow 的 publish job 必须声明同名 `environment`。

   也可以用 CLI 配置：

   ```bash
   npm login --registry=https://registry.npmjs.org
   npm trust github @swan-lake/mcp \
     --repo flycran/swan-lake \
     --file release.yml \
     --allow-publish \
     --yes \
     --registry=https://registry.npmjs.org
   npm trust list @swan-lake/mcp --registry=https://registry.npmjs.org
   ```

   `--file` 必须与 workflow 文件名完全一致（大小写敏感）。本机 npm 需 11.15+ 才提供 `npm trust` 命令。

4. **GitHub 仓库**：创建仓库并推送 `main`，本地配置 `origin` 指向该仓库。`package.json` 中的 `repository.url` 必须与实际仓库一致（当前为 `git+https://github.com/flycran/swan-lake.git`），否则 provenance 校验会失败。仓库非公开时不会自动生成 provenance。
5. **Actions 权限**：仓库需允许 GitHub Actions 运行。workflow 已声明 `contents: write`（创建 Release）与 `id-token: write`（OIDC），无需额外 secret。

> 迁移完成后，请删除仓库里遗留的 `NPM_TOKEN` secret，并撤销不再使用的 npm token。npm 可能优先使用配置中的 token，导致 OIDC 不生效。

## 版本约定

- 使用 SemVer：`0.1.0`、`0.2.0`、`1.0.0`。
- tag 为 `v` + `package.json` 版本，例如版本 `0.2.0` 对应 tag `v0.2.0`。
- 版本不一致时 workflow 会在发布前失败。
- 预发布版本使用 `v0.2.0-beta.1` 这类 tag；workflow 会用 `--tag next` 发布，GitHub Release 会标记为 prerelease。
- 如果 npm 上已存在该版本，workflow 会跳过 npm 发布，仅创建 GitHub Release，用于首次 bootstrap 或补建 Release。

## 本地预检

```bash
bun install --frozen-lockfile
bun run release:verify        # biome + typecheck + test + 构建并在 Node 下握手
npm pack --dry-run --ignore-scripts   # 检查实际打包内容
npm publish --dry-run         # 走一遍 prepack，不实际发布
```

`release:verify` 和 `prepack` 都会执行 `check:dist`，确保发布的是本次源码构建的 `dist/index.js`，而不是工作区残留产物。

## 发布步骤

首次发布完成 bootstrap 后，后续版本：

```bash
git switch main
git pull

bun install --frozen-lockfile
bun run release:verify

# 选择其一：patch / minor / major
npm version patch -m "chore(release): %s"

git push origin main --follow-tags
```

`npm version` 会更新 `package.json`、创建提交和 `v*` tag。推送 tag 后 workflow 分两个 job：

1. `publish` job：
   - 校验 tag 格式、tag 与 `package.json` 版本一致，并检查该版本是否已存在。
   - `bun run check`、`bun run typecheck`、`bun run test`、`bun run check:dist`。
   - `npm pack --dry-run` 检查发布包内容。
   - 版本不存在时执行 `npm publish`；公开仓库下 Trusted Publishing 自动生成 provenance，预发布版本额外加 `--tag next`。
2. `release` job（`needs: publish`）：
   - 通过后执行 `gh release create --generate-notes` 创建 GitHub Release，说明由 commit 自动生成。

两个 job 的权限分开：`publish` 只需要 `id-token: write`，`release` 只需要 `contents: write`。`release` 失败时可以直接重跑失败的 job，不会重复执行发布检查。

## 失败处理

- **`ENEEDAUTH` / 无法认证**：确认 workflow 有 `id-token: write`，且 npmjs 上配置的 workflow 文件名与 `release.yml` 完全一致。
- **`404 PUT`**：`repository`、workflow 文件名或 environment 与 npmjs 上的 Trusted Publishing 配置不一致。
- **`E422 repository.url`**：`package.json` 的 `repository.url` 与实际仓库不一致，或仓库不是公开仓库。
- **OIDC 不生效**：检查是否还残留 `NPM_TOKEN` / `NODE_AUTH_TOKEN` 或 `.npmrc` 中的 `_authToken`；npm 可能优先使用 token。
- **校验失败**：tag 已推送但未发布时，修复问题后删除并重新推送该 tag；如果版本已经发布，必须升版本，不能复用旧版本号。
- **npm 发布成功、GitHub Release 失败**：重跑失败的 `release` job 即可，`publish` job 不会重复执行；已存在的 Release 会跳过。
- **版本意外已存在**：确认是预期的 bootstrap 发布还是历史版本；不能覆盖已发布内容，需要发布新版本。

## 回滚与撤包

npm 不允许复用已发布的版本号，优先发布新补丁版本修复：

```bash
npm deprecate @swan-lake/mcp@0.1.1 "存在严重问题，请升级到 0.1.2"
```

发布 72 小时内可以撤包：

```bash
npm unpublish @swan-lake/mcp@0.1.1
```

如果只是 `latest` 指向错误，可把 dist-tag 移回旧版本：

```bash
npm dist-tag add @swan-lake/mcp@0.1.0 latest
```
