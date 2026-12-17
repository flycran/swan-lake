import { createClient } from '@hey-api/openapi-ts';
import { injectDeprecatedMarkers, loadContractSpec } from './api-contract/openapi-contract';

// 生成入口取代 openapi-ts CLI：读契约 → 注入未验证标记的 deprecated → 直接以内联 spec 对象生成，
// 无中间文件；plugins 与原 openapi-ts.config.ts 保持一致。
// DDS 域名由 client-config 的传输层路由，不拆 SDK。
await createClient({
  input: injectDeprecatedMarkers(loadContractSpec()),
  output: 'src/api',
  plugins: [
    '@hey-api/typescript',
    '@hey-api/sdk',
    {
      name: '@hey-api/client-fetch',
      // 官方 Runtime API：client.gen.ts 在创建 client 前调用该文件的 createClientConfig()
      // 不写 .ts 扩展名，避免生成需要 allowImportingTsExtensions 的 import
      runtimeConfigPath: './src/lanhu/api/client-config',
    },
  ],
});
