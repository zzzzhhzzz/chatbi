# ChatBI Superset Agent Demo

一个零依赖、可直接运行的 ChatBI / `Superset Agent Mode` 演示工程。当前重点是把自然语言问题转成可解释的 dashboard 更新，并沉淀为可测试、可交付的 agent 能力骨架。

## 启动

```bash
npm start
```

默认打开 `http://127.0.0.1:8000`；如果该端口已被占用，服务会自动回退到 `http://127.0.0.1:8123`。

## 主要能力

- `Classic Mode + Agent Mode` 双模式切换
- `POST /api/v1/agent/chat` 生成和更新 dashboard
- `GET /api/v1/agent/capabilities` 暴露 agent 支持的意图、指标、维度、trace 字段和端点
- `POST /api/v1/agent/save-dashboard` 将 Agent 结果保存为正式 dashboard
- 销售经营语义层、上下文继承、可解释 trace
- 产品线归因：支持追问“华东哪个产品线影响最大”，返回收入拖累、相对降幅和证据排名
- 区域排行：支持追问“哪个区域线上转化更高”，自动放宽上一轮区域过滤器并保留渠道上下文
- 查询计划：trace 中返回当前分析对应的 SQL 形态，便于后续接 Superset Dataset 或真实数据库
- 图表上下文：支持点击产品/区域图后用“哪个影响最大”“哪个转化更高”这类短追问触发正确分析
- Agent Runtime：结构化执行 `observe -> plan -> tool -> validate -> respond`，trace 中保留工具调用步骤
- LLM Planner：配置 `DEEPSEEK_API_KEY` 后，`POST /api/v1/agent/chat` 会优先调用 DeepSeek 生成结构化计划，再执行本地工具；也支持 `OPENAI_API_KEY`
- LLM Tool Executor：按模型生成的 `toolPlan` 执行语义查询计划和数据排名工具，trace 中保留每一步输入输出
- LLM 计划修复与 fallback：模型漏掉或返回错误工具计划时会修复为 canonical plan；模型调用失败时降级到本地 agent，并在 trace 中标记原因
- Planner Guardrails：对异常归因、渠道对比、泛化行动建议、模糊问题澄清和非销售域请求做确定性校验，避免盲信模型漂移输出
- Superset Dataset Connector：配置 Superset 后可读取 dataset 元数据，并通过 SQL Lab API 执行 agent 生成的查询计划；未配置或执行失败时回退 seed records，并在 trace 标记
- 澄清策略：遇到“帮我看看哪里有问题”这类缺少指标/维度的问题，会追问而不是硬猜
- 工作流意图：支持“保存当前 dashboard”并交给保存 API，而不是误判为普通分析问题
- 上下文控制：支持“回到销售总览”清空继承过滤器，避免多轮对话越聊越窄
- 保存结果会持久化到 `data/state.json`

## 工程结构

- `server.js`：零依赖 HTTP 服务与 API 路由
- `lib/agentEngine.js`：agent 语义解析、上下文管理、归因计算、trace 生成
- `lib/agentRuntime.js`：agent 执行循环、工具注册表、澄清策略
- `lib/llmPlanner.js`：大模型 planner，把用户请求转成结构化 intent、context、tool plan
- `lib/modelProvider.js`：DeepSeek、OpenAI provider 与测试用 fake provider
- `lib/dataConnector.js`：Superset dataset 数据连接层，负责 dataset 元数据读取、SQL 执行和结果归一化
- `lib/agentToolExecutor.js`：执行 LLM 生成的本地工具计划，并沉淀 query/evidence
- `lib/semanticLayer.js`：销售语义层，定义 dataset、metrics、dimensions、chart context
- `lib/queryPlanner.js`：把 agent 上下文编译成 ranking/comparison 查询计划和 SQL
- `lib/dashboardBuilder.js`：dashboard spec 和 widget 构建
- `lib/seedData.js`：销售经营 demo 数据和语义标签
- `lib/stateStore.js`：dashboard 保存与读取
- `public/`：静态前端
- `tests/agent.test.js`：核心 agent 行为测试
- `tests/server.test.js`：HTTP API 集成测试
- `scripts/agentSmoke.js`：服务启动后的端到端 smoke 检查
- `evals/agentCases.json`：固定 agent 质量评测集
- `scripts/evaluateAgent.js`：离线评测 runner，用于持续检查 intent、filters、trace、evidence

## Agent 合约

`POST /api/v1/agent/chat` 输入：

```json
{
  "message": "华东哪个产品线影响最大？",
  "conversation_id": "conv-...",
  "selected_chart_id": "chart-product"
}
```

输出重点字段：

- `intent`：识别到的意图，例如 `overview`、`anomaly_breakdown`、`product_driver_analysis`、`save_request`
- `dashboard_patch`：本轮是否替换或保持 dashboard
- `trace.plan`：agent 执行计划
- `trace.confidence`：意图置信度
- `trace.evidence`：归因证据、保存目标或域边界原因
- `trace.evidence.queryPlan`：本轮分析对应的 ranking/comparison 查询计划与 SQL
- `trace.runtimeSteps`：runtime 的 observe/plan/tool/validate/respond 或 clarify 步骤
- `trace.model` / `trace.llmPlan`：启用 LLM Planner 时返回模型信息与结构化计划，`trace.llmPlan.repair` 会标记计划修复
- `trace.toolExecutions`：LLM tool plan 的实际执行步骤、输入和输出
- `trace.llmFallback`：LLM planning 失败后降级到本地 agent 的原因
- `trace.evidence.source`：证据来源，例如 `superset`、`seed_records_fallback` 或 `llm_tool_executor`

## LLM Agent 模式

默认无环境变量时，服务会走本地 fallback，便于离线测试。要启用真正的大模型 agent，推荐使用 DeepSeek：

```bash
export DEEPSEEK_API_KEY=your_api_key
export DEEPSEEK_MODEL=deepseek-v4-flash
npm start
```

启用后，`POST /api/v1/agent/chat` 的执行链路是：

```text
user message -> DeepSeek LLM Planner -> validated/repaired tool plan -> local tool executor -> dashboard response
```

测试里使用 fake model provider 验证 LLM 调用链，不会消耗真实 API。

也支持 OpenAI fallback：

```bash
export OPENAI_API_KEY=your_api_key
export OPENAI_MODEL=gpt-5.4-mini
```

`GET /api/v1/agent/capabilities` 可用于验收和前端自描述，返回：

- `intents`：当前支持的 agent 意图
- `metrics` / `dimensions`：销售语义层范围
- `chartContext`：图表 id 到语义维度的映射
- `traceFields`：trace 的结构化字段
- `modelProviders`：DeepSeek/OpenAI 配置入口
- `dataSources`：Superset dataset / seed records 数据源配置入口

## Superset Dataset 数据源

默认仍使用内置 seed records，便于离线测试。要让 LLM 生成的 `toolPlan` 走真实 Superset dataset，可配置：

```bash
export SUPERSET_BASE_URL=http://127.0.0.1:8088
export SUPERSET_DATASET_ID=42
export SUPERSET_ACCESS_TOKEN=your_superset_access_token
# 如果 dataset metadata 没有返回 database id，可显式指定
export SUPERSET_DATABASE_ID=1
npm start
```

执行链路会变成：

```text
LLM toolPlan -> semantic query plan SQL -> Superset /api/v1/sqllab/execute/ -> normalized evidence -> dashboard
```

当前 connector 会读取 `GET /api/v1/dataset/:id` 获取 dataset 元数据，并把 ranking/comparison SQL 交给 Superset SQL Lab 同步执行。若 Superset 超时或返回错误，本轮工具执行会标记为 `fallback`，证据来源变为 `seed_records_fallback`，避免 chat API 直接失败。

## 交付检查

```bash
npm test
```

当前测试覆盖：

- 默认 dashboard 布局稳定性
- 多轮对话上下文继承
- 非销售域问题降级
- 产品线归因追问
- 区域线上转化率排行
- 查询计划 SQL 生成
- 产品/区域图表上下文消歧
- 回到总览时清空继承过滤器
- 保存请求作为工作流意图处理
- HTTP API bootstrap、chat ranking、save workflow
- capabilities 自描述接口
- DeepSeek OpenAI-compatible JSON mode provider
- LLM tool plan repair、tool execution trace、planning failure fallback
- LLM planner intent guardrails：异常问题、渠道对比、行动建议、模糊澄清、非销售域边界
- Superset dataset connector：dataset metadata、SQL execution、ranking evidence normalization、connector failure fallback

服务启动后可执行 smoke 检查：

```bash
npm run smoke
```

离线 agent 质量评测：

```bash
npm run eval
```

当前评测集覆盖：

- 异常归因
- 产品线追问
- 区域转化率排行
- 上下文重置
- 保存工作流
- 图表上下文消歧
- LLM planner 调用链
- 模糊问题澄清
- 非销售域降级
