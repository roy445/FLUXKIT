// AI 測試入口：啟動 mock NVIDIA server，再以 tsx 執行 scripts/test-ai-checks.ts。
// 用法：npm run test:ai（不連真實 NVIDIA、不需金鑰）
import { spawn } from "node:child_process";
import { createMockServer } from "./mock-nvidia.mjs";

const { server } = createMockServer();
server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 18081;
  const base = `http://127.0.0.1:${port}`;
  console.log(`mock-nvidia on ${base}`);

  const env = {
    ...process.env,
    MOCK_URL: base,
    NVIDIA_API_KEY: "mock-test-key",
    NVIDIA_API_BASE_URL: base,
    NVIDIA_INTEGRATE_BASE_URL: base,
    NVIDIA_RATE_LIMIT_PER_MIN: "100",
  };

  const child = spawn("node_modules/.bin/tsx", ["scripts/test-ai-checks.ts"], {
    env,
    stdio: "inherit",
    cwd: process.cwd(),
  });
  child.on("exit", (code) => {
    server.close();
    process.exit(code ?? 1);
  });
});
