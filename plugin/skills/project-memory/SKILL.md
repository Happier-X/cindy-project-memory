---
name: project-memory
description: 自动同步和召回当前项目的长期约定、技术决策与踩坑经验，插件已在后台自动写入原生记忆。当用户提到项目约定、历史决策、既往踩坑经验，或在项目中开始新工作时使用。
---

# 项目记忆

本插件已在后台自动收集项目规则，并通过内置同步器写入 Cindy 原生项目记忆，因此大多数记忆可直接用 `cindy_memory` 检索。

## 需要补充核实时

当用户询问项目约定、历史选型或既往经验，而 `cindy_memory.memory_search({scope:"project", query})` 未返回足够结果时：

1. 调用本插件 `pm_context`（通过 `ghost_call`，`ghost_id: "project-memory"`，`tool: "pm_context"`，`args: {}`）。
2. 返回的 `notes` 中 `needsUpdate: true` 的条目可能尚未同步到原生记忆，可用 `memory_write({scope:"project", type:"project", name:nativeFile 或 suggestedSlug, title, description, body, mode})` 写入。
3. 写入成功后调用 `pm_sync_ack`（`{"items":[{"id","text","filename"}]}`）回执。

用户也可直接说“立即同步项目记忆”，调用本插件 `pm_sync_now`（无参数）让插件后台直接把已就绪备忘写入当前项目的原生记忆。

## 注意

- 只操作当前项目的 `scope:"project"` 记忆，不写入用户记忆或跨项目目录。
- 含密钥、密码的内容不要写入。同步过程尽量静默，不打断用户工作。
