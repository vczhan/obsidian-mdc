# 重构计划：消除补丁叠补丁，简化为最优解

## 0. 目标

经过 30+ 轮调试，代码积累了大量临时补丁。审查发现最严重的是 `main.ts` 的容器机制（全局 MutationObserver + setTimeout + 文本匹配 + sourceCache + ctx shim + getFilenameFromSourceText），以及大量死代码、重复逻辑、未验证的 CM6 平行实现。

**重构核心**：
1. 容器改**同步处理**（信任 Obsidian 重渲染重试），删除整套延迟机制
2. **移除未验证的 CM6 容器栈**（3 个文件）
3. 清理所有死代码、消除重复、修正设计缺陷

## 1. main.ts 容器机制重构（最核心）

**删除**（~170 行）：
- `installContainerGuard` 方法（全局 MutationObserver + setTimeout + document.querySelectorAll 文本匹配）
- `containerObservers` Set + onunload 清理
- `makeCtxFromSourcePath` 函数（@ts-expect-error 访问私有 renderer/addChild）
- `appInstance` 模块级全局变量
- `sourceCache` Map + `cachedRead` 预读逻辑
- `data-omdc-pending` 属性（写了从不读）

**新 `processContainers`（同步）**：
```ts
for (const p of paragraphs) {
    if (isProcessed(p)) continue;
    const text = p.textContent?.trim() ?? "";
    // closer: 标记 wrapper + display:none（保留边界）
    if (matchBlockClose(text)) { ...; continue; }
    // opener: 同步收集 + 渲染
    const open = matchContainer(text);
    if (!open) continue;
    const handled = renderCodeGroup/Tree/Collapse(p, open, settings, ctx);  // 用原始 ctx
    if (handled) markProcessed(p.parentElement);
}
```

**信任 Obsidian 重试的原理**：opener 第一次被 post-processor 处理时，代码块 wrapper 可能还没渲染 → `collectReadingContainer` 返回 null → handled=false → 不标记 processed。Obsidian 会多次重渲染（Prism 高亮、布局等），每次重渲染都重新调用 post-processor。当代码块渲染好后，同步收集就能成功。

**filename 解析**：
- 优先 `getFilenameFromSection(pre, ctx)`（原始 ctx，同步可用）
- 失败时保留 `getFilenameFromSourceText` 作为 fallback（简化：去掉 sourceCache 预读，改为 `collectReadingContainer` 内同步读 vault 缓存或忽略）

## 2. 移除 CM6 容器栈（3 文件删除）

**删除文件**：
- `src/editorview/containers-field.ts`
- `src/editorview/active-tab-field.ts`
- `src/editorview/container-widget.ts`

**修改**：
- `extensions.ts`：移除 3 个 import + 注册行
- `header-view-plugin.ts`：移除 `containersField` 依赖 + `containerBlockRanges` 排除逻辑（CM6 不做容器，所有代码块都加 header）

**保留**（已验证有价值）：
- `settings-field.ts`（Facet，设计正确）
- `code-block-positions.ts`（行级增强基础）
- `line-decorations.ts`（行高亮/行号/diff）
- `header-view-plugin.ts` + `header-widget.ts`（filename header）

## 3. 清理死代码

**删除**：
- `dom.ts`：`collectSiblingsUntil`、`findContentRoot`、`detach`（0 调用）
- `line-markers.ts`：`parseLineMarkers`、`LineMarkerResult`、`wordToKind`、`MARKER_RE`、`MARKER_RE` 常量（整个 Reading 路径死代码，只保留 `LineMarkerKind` 类型）
- `container-model.ts`：`containerId` 函数（0 调用）
- `container-collect.ts`：`ReadingCollectedContainer.opener` 字段（0 读取）
- `widgets/code-group-dom.ts`：`resolveCodeGroupActive`
- `widgets/code-tree-dom.ts`：`resolveCodeTreeActive`
（两者从不传 current 参数，等价于 `defaultActiveIndex`）

**降级为私有**（去 export）：
- `dom.ts`：`PROCESSED_ATTR` 常量
- `widgets/code-block-header-dom.ts`：`buildCopyButtonDom`
- `parser/container.ts`：`matchBlockOpen`/`BlockOpen`/`matchBlockClose`（保留 `matchBlockClose` 因为 main.ts 用）/`CONTAINER_NAMES`/`isContainerName`/`parseBlockProps` 等（只保留 `matchContainer`/`ContainerOpen`/`ContainerName` 对外）

## 4. 消除重复

**统一 MARKER_RE + kind 映射**（3-4 处复制 → 1 处）：
- 在 `parser/line-markers.ts` 保留 `LineMarkerKind` 类型 + 导出 `MARKER_RE` 正则 + `MARKER_KIND_TO_CLASS` 映射表
- `reading/line-utils.ts` 和 `editorview/code-block-positions.ts`、`editorview/line-decorations.ts` 改为 import

**统一 closer 清理**（当前做两次，矛盾）：
- `main.ts` 只标记 `data-omdc-closer` + `display:none`（保留边界）
- `container-collect.ts` 的 `placeReadingContainer` 不再 `closerWrapper.empty()`（信任 display:none）

**统一 skipHeader**（当前不一致）：
- code-tree 也传 `skipHeader: true`（它的 tree sidebar 也显示 filename）
- 删除三处手动 `block.pre.querySelector(":scope > .omdc-header")?.remove()`（与 `!isProcessed` 守卫矛盾，无效操作）

## 5. 修正设计缺陷

**`ContainerModel` 剥离 CM6 位置字段**：
- `container-model.ts` 的 `ContainerModel` 只保留 `name`/`props`/`blocks`
- 删除 `openerFrom?`/`closerTo?`/`blockRanges?`（CM6 专用，移除 CM6 容器栈后无人用）

**`code-block.ts` 轮询改 MutationObserver**（可选优化）：
- `setInterval(50ms × 40)` → `MutationObserver` 观察 `<code>` 的 class 变化，检测 `is-loaded` 后一次性触发 + disconnect
- 更高效（零空转）、更准确

## 6. 小清理

- 修正 `container-collect.ts:67-105` 的 tab/空格混排缩进
- `code-block.ts` 的 `onload` 复用基类的 try/catch（override `render` 而非 `onload`）
- `render-child.ts` 的 `render()` no-op 考虑删除或简化

## 7. 实施顺序（按风险从低到高）

### Phase A：纯删除死代码（零风险）
- 删 dom.ts 的 3 个死函数
- 删 line-markers.ts 的死路径（保留类型）
- 删 containerId、opener 字段、resolveXxxActive
- 去 export 降级
- **验证**：typecheck + build + test:parser 通过

### Phase B：移除 CM6 容器栈
- 删 3 文件，改 extensions.ts + header-view-plugin.ts
- **验证**：typecheck + build 通过

### Phase C：统一重复（MARKER_RE、closer、skipHeader）
- 抽 MARKER_RE 到 line-markers.ts，两处 import
- 统一 closer 清理
- 统一 skipHeader（code-tree 加，删手动 remove）
- **验证**：typecheck + build + test:parser

### Phase D：main.ts 容器同步化（核心，风险最高）
- 重写 processContainers 为同步
- 删 installContainerGuard/makeCtxFromSourcePath/appInstance/sourceCache/containerObservers
- **验证**：实际在 Obsidian 测试 TEST.md #8/#9（阅读视图刷新场景）

### Phase E：剥离 ContainerModel 位置字段 + 小清理
- container-model.ts 精简
- code-block.ts 轮询改 MutationObserver（可选）
- 缩进修正、基类复用
- **验证**：完整 TEST.md 9 用例

## 8. 关键风险与对策

1. **同步处理时代码块未渲染**：信任 Obsidian 重试。如果实际不重试（某些场景），fallback 到 setTimeout(0) 单次延迟（非全局 observer）。Phase D 先验证，不行再调整。
2. **filename 在非当前 section 的 pre 上 getSectionInfo 失败**：保留 `getFilenameFromSourceText` 作为 fallback（但简化，去掉 sourceCache 预读，按需读 vault）。
3. **CM6 移除容器栈后 header-view-plugin 排除逻辑**：直接删（CM6 不做容器，所有块都加 header）。
4. **Phase D 是行为变更**：必须实机验证。其余 Phase 是纯重构（行为不变）。

## 9. 预期收益
- main.ts 从 ~240 行降到 ~100 行，消除 5 个互相打架的机制
- 删除 3 个未验证的 CM6 文件（~600 行）
- 删除 ~10 处死代码
- 消除 3-4 处重复逻辑
- 去掉所有 @ts-expect-error 和 as never cast
- 修正 ContainerModel 的 view-agnostic 设计缺陷
