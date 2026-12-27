# 引文核查的对照实验

同一组 16 句，四轮各取首次有效响应。末轮和初版都判对了 15 句。变化最大的是证据覆盖，找到全部指定依据的题目从 8 道增加到 13 道。代价是在线请求从 2 次增加到 3 次，其中一条有明确错误的句子需要交还作者复核。

| 指标 | [初版](baseline.json) | [分段判断](intermediate.json) | [补查缺失数字](numeric-check.json) | [独立反证检查](current.json) |
| --- | ---: | ---: | ---: | ---: |
| 判定符合预期 | 15/16 | 16/16 | 14/16 | 15/16 |
| 命中至少一处指定依据 | 13/14 | 13/14 | 13/14 | 13/14 |
| 命中全部指定依据 | 8/14 | 10/14 | 10/14 | 13/14 |
| 判定正确且指定依据齐全 | 8/14 | 10/14 | 10/14 | 12/14 |
| 误放不支持或未涉及的断言，越低越好 | 1/9 | 0/9 | 1/9 | 0/9 |
| 未涉及且正确返回需复核、无引文 | 2/2 | 2/2 | 2/2 | 2/2 |
| 在线请求次数 | 2 | 2 | 3 | 3 |

**这是开发回归测试。** 用例在第一轮前标注。第四轮针对前三轮暴露的入组人数错误改进了复核指令，属于看过错题的复测。仅两篇论文，部分题共享段落，每版只跑一轮。10 次请求均返回 `reflection/beam-contributor`。结果无法估计陌生论文上的准确率，也无法将差异单独归因于某项改动。

## 为什么把 S05 交还作者

[待核句](cases.json)称研究共招募 61 名本科生入组，其中 59 人报告绩点。三处原文各自回答不同问题。

| 研究阶段 | 人数 | 原文位置 |
| --- | ---: | --- |
| 入组 | 63 | [第 9 页 Participants](../web/papers/sleep.pdf#page=9) |
| 摘要中的研究对象 | 61 | [第 1 页摘要](../web/papers/sleep.pdf#page=1) |
| 报告绩点 | 59 | [第 10 页 Statistics](../web/papers/sleep.pdf#page=10) |

初版和第三轮把 61 当作入组人数，第二轮判对但漏引第 9 页。第三轮只查未找到的数字，原文里确有 61 和 59，无法防止混淆口径。末轮将符合条件的数字主张再交给同一模型，提供全文，不展示首轮判定。两次意见不一致时保留双方证据，交还作者。S05 最终展示了上表三处依据，预期为不支持，返回需复核，仍计判定未中。

## 其他边界

- **S01** 各轮都引到了描述相关性的其他原句。测试要求命中第 6 页讨论前的总结段，末轮引第 4 页和第 1 页，严格定位记为未中。
- **S09** 第二轮建议仅留下“未达到统计显著（p = 0.16）”，丢失了分组条件。第三轮退回复核，第四轮保留了 14 天的条件。上表不评分改写质量。
- **M02、M03** 初版只选到限制，后续三轮同时指到 [GPU 训练加速及 CPU、分子动力学模拟的限制](../web/papers/materials.pdf#page=17)。

## 复核与重跑

[用例](cases.json)含 7 条支持、7 条不支持、2 条未涉及。有直接依据的 14 题按 PDF 页码和原句短语严格匹配，忽略连续空格。额外引文不加分也不扣分。另 2 题的 `scope` 仅供人工查看研究范围。每份记录附有引擎源码摘要、输入摘要、模型名和逐句证据。输入摘要不一致时脚本拒绝比较。

在仓库根目录使用 Node.js 22 或更新版本，离线查看对比和单句原文。

```sh
node eval/bench.mjs check
node eval/bench.mjs compare eval/baseline.json eval/intermediate.json eval/numeric-check.json eval/current.json
node eval/bench.mjs inspect S05 eval/baseline.json eval/intermediate.json eval/numeric-check.json eval/current.json
```

在线重跑会通过 [Kilo](https://kilo.ai/docs/gateway/authentication) 发送公开资料。初版须有 [523b1c7](https://github.com/QiutongJin-260502/citework-review/commit/523b1c73d289e07b8e5671d3da942bd5d944b848) 的 Git 历史，`current` 使用本地代码，中间两轮仅保留运行记录。免费模型路由及输出可能变化。

```sh
node eval/bench.mjs run baseline run-old.json
node eval/bench.mjs run current run-new.json
node eval/bench.mjs compare run-old.json run-new.json
```

四轮均先测睡眠论文 11 句，再测 DeePMD-kit 5 句。每批共享同一篇论文，可能有额外的复核请求。统一使用初版正文，剔除后来补录的表格行，全部题目可依据正文核查或确认文中未报告相关信息。评测脚本只把论文和待核句交给各版本核查函数，不传入参考判定、定位、答题理由或示例选段。
