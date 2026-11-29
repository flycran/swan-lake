# 通用 agent / 裁判 / 截图镜像。
# 被测 MCP server 的构建产物在 run 时复制进挂载目录，镜像不绑定任何方案。
# 构建上下文是仓库根目录：docker build -f benchmark/docker/Dockerfile .
FROM ghcr.io/jdx/mise:debian

ARG NODE_VERSION=24
ARG BUN_VERSION=1.4.5
ARG CLAUDE_CODE_VERSION=2.1.332
ARG PLAYWRIGHT_VERSION=1.65.1
ARG PLAYWRIGHT_MCP_VERSION=0.0.86

# 浏览器统一装到固定路径，非 root 运行用户只需可读
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN --mount=type=cache,target=/mise/cache \
 mise use -g \
      node@${NODE_VERSION} \
      bun@${BUN_VERSION} \
 && mise reshim

# 全局前缀只在构建期生效；不要导出成镜像 ENV，否则非 root 运行时 bun 会把
# 安装缓存算到 /usr/local/install/cache，写入直接 EACCES。运行时不设
# BUN_INSTALL，bun 按约定回落到可写的 $HOME/.bun。
RUN --mount=type=cache,target=/root/.bun \
    BUN_INSTALL=/usr/local bun add -g @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} playwright@${PLAYWRIGHT_VERSION} @playwright/mcp@${PLAYWRIGHT_MCP_VERSION}

# apt 默认不重试单个下载，网络抖动一次就会中断整个构建
RUN printf 'Acquire::Retries "5";\n' > /etc/apt/apt.conf.d/80-retries

RUN --mount=type=cache,target=/var/cache/apt \
    playwright install-deps chromium-headless-shell \
 && rm -rf /var/lib/apt/lists/*

# 截图只用默认 headless，不需要完整 chromium
RUN playwright install chromium-headless-shell \
 && chmod -R 755 /ms-playwright

# 复用仓库的像素指标实现
RUN --mount=type=cache,target=/root/.npm \
    mkdir -p /opt/bench-tools \
  && cd /opt/bench-tools \
  && npm init -y >/dev/null \
  && npm install sharp ssim.js pixelmatch

COPY --chmod=755 benchmark/docker/bench-time benchmark/docker/bench-wait.ts benchmark/docker/bench-capture.ts /usr/local/bin/
COPY benchmark/docker/bench-compare.ts /opt/bench-tools/docker/
COPY benchmark/src/metrics/pixel.ts /opt/bench-tools/src/metrics/
COPY benchmark/src/types.ts /opt/bench-tools/src/

# 基础镜像的 /etc/profile 会重置 PATH；login shell 用 shims 模式重新激活 mise
RUN printf 'eval "$(mise activate bash --shims)"\n' > /etc/profile.d/mise.sh

WORKDIR /workspace